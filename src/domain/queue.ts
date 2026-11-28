// Fila offline de processamento de notas: transcribe → extract → embed (spec §4.2).
import { AiError, type AiClients } from '@/ai/ports';
import type { SqlDb } from '@/db/types';
import { newId } from '@/lib/id';

import { chunkNote } from './chunking';
import { buildExtractionRequest, normalizeExtraction } from './extraction';
import { getNote, replaceExtraction, setNoteFields } from './notes';
import { encodeEmbedding } from './vector';

export type Step = 'transcribe' | 'extract' | 'embed';

export interface ProcessorDeps {
  db: SqlDb;
  ai: () => AiClients | null;
  now?: () => Date;
  /** Chamado a cada falha de job (diagnóstico). */
  /** Diagnóstico: resultado da extração de cada nota. */
  onExtracted?: (info: { createdAt: string; text: string; extraction: unknown }) => void;
  onError?: (info: { step: Step; noteId: string; error: unknown }) => void;
}

export interface RunResult {
  processed: number;
  /** Jobs tentados nesta rodada (sucesso ou falha): a UI recarrega quando > 0. */
  attempted: number;
  paused: null | 'no_key' | 'auth' | 'network';
}

export const MAX_ATTEMPTS = 5;
export const BASE_BACKOFF_MS = 30_000;
export const SILENT_TITLE = 'Áudio sem fala';

type JobRow = { id: string; note_id: string; step: Step; attempts: number };

export function createProcessor(deps: ProcessorDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  let running = false;
  let suspended = false;
  let lastPaused: RunResult['paused'] = null;
  let idle: Promise<unknown> = Promise.resolve();

  async function enqueue(noteId: string, step: Step) {
    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM jobs WHERE note_id = ?', [noteId]);
      await tx.run('INSERT INTO jobs(id,note_id,step,attempts,next_run_at) VALUES(?,?,?,0,?)', [
        newId(),
        noteId,
        step,
        now().toISOString(),
      ]);
      await setNoteFields(tx, noteId, { status: 'pending', error: null });
    });
  }

  /** Substitui o job atual pelo próximo passo; false se o job sumiu (nota editada/apagada no meio). */
  async function advanceJob(job: JobRow, next: Step | null, d: SqlDb = db): Promise<boolean> {
    return d.transaction(async (tx) => {
      const { changes } = await tx.run('DELETE FROM jobs WHERE id = ?', [job.id]);
      if (changes === 0) return false;
      if (next)
        await tx.run('INSERT INTO jobs(id,note_id,step,attempts,next_run_at) VALUES(?,?,?,0,?)', [
          newId(),
          job.note_id,
          next,
          now().toISOString(),
        ]);
      return true;
    });
  }

  const jobAlive = async (id: string, d: SqlDb = db) => !!(await d.get('SELECT 1 AS x FROM jobs WHERE id = ?', [id]));

  async function runStep(job: JobRow, ai: AiClients): Promise<void> {
    const note = await getNote(db, job.note_id);
    if (!note) {
      await db.run('DELETE FROM jobs WHERE id = ?', [job.id]);
      return;
    }
    await setNoteFields(db, note.id, { status: 'processing' });

    if (job.step === 'transcribe') {
      const text = note.audioPath
        ? (await ai.transcriber.transcribe(note.audioPath, { durationMs: note.audioDurationMs ?? undefined })).trim()
        : '';
      if (!(await jobAlive(job.id))) return;
      if (!text) {
        await db.transaction(async (tx) => {
          await setNoteFields(tx, note.id, { text: '', title: SILENT_TITLE, kind: 'other', status: 'ready', error: null });
          await advanceJob(job, null, tx);
        });
        return;
      }
      await db.transaction(async (tx) => {
        await setNoteFields(tx, note.id, { text });
        await advanceJob(job, 'extract', tx);
      });
      return;
    }

    if (job.step === 'extract') {
      if (!note.text.trim()) {
        await db.transaction(async (tx) => {
          await setNoteFields(tx, note.id, {
            title: note.source === 'voice' ? SILENT_TITLE : 'Nota vazia',
            kind: 'other',
            status: 'ready',
            error: null,
          });
          await advanceJob(job, null, tx);
        });
        return;
      }
      const raw = await ai.llm.structured(buildExtractionRequest(note.text, note.createdAt));
      const extraction = normalizeExtraction(raw);
      deps.onExtracted?.({ createdAt: note.createdAt, text: note.text, extraction });
      await db.transaction(async (tx) => {
        if (!(await jobAlive(job.id, tx))) return; // texto editado enquanto a IA respondia: descarta
        await replaceExtraction(tx, note.id, extraction);
        await advanceJob(job, 'embed', tx);
      });
      return;
    }

    // embed
    const chunks = chunkNote(note.title ?? '', note.text);
    const vectors = await ai.embedder.embed(chunks);
    await db.transaction(async (tx) => {
      if (!(await jobAlive(job.id, tx))) return;
      await tx.run('DELETE FROM chunks WHERE note_id = ?', [note.id]);
      for (let i = 0; i < chunks.length; i++) {
        await tx.run('INSERT INTO chunks(id,note_id,ord,text,embedding) VALUES(?,?,?,?,?)', [
          newId(),
          note.id,
          i,
          chunks[i],
          encodeEmbedding(vectors[i]),
        ]);
      }
      await setNoteFields(tx, note.id, { status: 'ready', error: null });
      await advanceJob(job, null, tx);
    });
  }

  async function recordFailure(job: JobRow, err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const attempts = job.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await db.transaction(async (tx) => {
        await tx.run('DELETE FROM jobs WHERE id = ?', [job.id]);
        await setNoteFields(tx, job.note_id, { status: 'failed', error: message });
      });
      return;
    }
    const next = new Date(now().getTime() + BASE_BACKOFF_MS * 2 ** (attempts - 1)).toISOString();
    await db.run('UPDATE jobs SET attempts = ?, next_run_at = ?, last_error = ? WHERE id = ?', [attempts, next, message, job.id]);
    await setNoteFields(db, job.note_id, { status: 'pending' });
  }

  return {
    async submitNote(noteId: string): Promise<void> {
      const note = await getNote(db, noteId);
      if (!note) return;
      await enqueue(noteId, note.source === 'voice' && !note.text.trim() ? 'transcribe' : 'extract');
    },

    async resubmitAfterEdit(noteId: string): Promise<void> {
      await enqueue(noteId, 'extract');
    },

    async retryNote(noteId: string): Promise<void> {
      const note = await getNote(db, noteId);
      if (!note) return;
      await enqueue(noteId, note.source === 'voice' && !note.text.trim() ? 'transcribe' : 'extract');
    },

    async pendingCount(): Promise<number> {
      const r = await db.get<{ n: number }>('SELECT COUNT(DISTINCT note_id) AS n FROM jobs');
      return r?.n ?? 0;
    },

    /** Para a fila (ex.: durante o import de backup): espera a rodada atual e bloqueia novas até resume(). */
    async suspend(): Promise<void> {
      suspended = true;
      await idle;
    },

    resume(): void {
      suspended = false;
    },

    async runOnce(): Promise<RunResult> {
      if (running || suspended) return { processed: 0, attempted: 0, paused: lastPaused };
      running = true;
      let done!: () => void;
      idle = new Promise<void>((r) => (done = r));
      let processed = 0;
      let attempted = 0;
      try {
        for (;;) {
          const job = await db.get<JobRow>(
            'SELECT id, note_id, step, attempts FROM jobs WHERE next_run_at <= ? ORDER BY next_run_at, rowid LIMIT 1',
            [now().toISOString()],
          );
          if (!job) {
            lastPaused = null;
            return { processed, attempted, paused: null };
          }
          const ai = deps.ai();
          if (!ai) {
            lastPaused = 'no_key';
            return { processed, attempted, paused: 'no_key' };
          }
          attempted++;
          try {
            await runStep(job, ai);
            processed++;
          } catch (err) {
            deps.onError?.({ step: job.step, noteId: job.note_id, error: err });
            // Sem chave válida ou sem rede: pausa sem consumir tentativa (a nota espera, nunca vira failed por isso).
            if (err instanceof AiError && (err.kind === 'auth' || err.kind === 'network')) {
              await setNoteFields(db, job.note_id, { status: 'pending' });
              lastPaused = err.kind;
              return { processed, attempted, paused: err.kind };
            }
            await recordFailure(job, err);
          }
        }
      } finally {
        running = false;
        done();
      }
    },
  };
}

export type Processor = ReturnType<typeof createProcessor>;
