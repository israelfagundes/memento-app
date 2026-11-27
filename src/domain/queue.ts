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
}

export interface RunResult {
  processed: number;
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

  async function enqueue(noteId: string, step: Step) {
    await db.transaction(async () => {
      await db.run('DELETE FROM jobs WHERE note_id = ?', [noteId]);
      await db.run('INSERT INTO jobs(id,note_id,step,attempts,next_run_at) VALUES(?,?,?,0,?)', [
        newId(),
        noteId,
        step,
        now().toISOString(),
      ]);
      await setNoteFields(db, noteId, { status: 'pending', error: null });
    });
  }

  /** Substitui o job atual pelo próximo passo; false se o job sumiu (nota editada/apagada no meio). */
  async function advanceJob(job: JobRow, next: Step | null): Promise<boolean> {
    return db.transaction(async () => {
      const { changes } = await db.run('DELETE FROM jobs WHERE id = ?', [job.id]);
      if (changes === 0) return false;
      if (next)
        await db.run('INSERT INTO jobs(id,note_id,step,attempts,next_run_at) VALUES(?,?,?,0,?)', [
          newId(),
          job.note_id,
          next,
          now().toISOString(),
        ]);
      return true;
    });
  }

  const jobAlive = async (id: string) => !!(await db.get('SELECT 1 AS x FROM jobs WHERE id = ?', [id]));

  async function runStep(job: JobRow, ai: AiClients): Promise<void> {
    const note = await getNote(db, job.note_id);
    if (!note) {
      await db.run('DELETE FROM jobs WHERE id = ?', [job.id]);
      return;
    }
    await setNoteFields(db, note.id, { status: 'processing' });

    if (job.step === 'transcribe') {
      const text = note.audioPath ? (await ai.transcriber.transcribe(note.audioPath)).trim() : '';
      if (!(await jobAlive(job.id))) return;
      if (!text) {
        await db.transaction(async () => {
          await setNoteFields(db, note.id, { text: '', title: SILENT_TITLE, kind: 'other', status: 'ready', error: null });
          await advanceJob(job, null);
        });
        return;
      }
      await db.transaction(async () => {
        await setNoteFields(db, note.id, { text });
        await advanceJob(job, 'extract');
      });
      return;
    }

    if (job.step === 'extract') {
      if (!note.text.trim()) {
        await db.transaction(async () => {
          await setNoteFields(db, note.id, {
            title: note.source === 'voice' ? SILENT_TITLE : 'Nota vazia',
            kind: 'other',
            status: 'ready',
            error: null,
          });
          await advanceJob(job, null);
        });
        return;
      }
      const raw = await ai.llm.structured(buildExtractionRequest(note.text, note.createdAt));
      const extraction = normalizeExtraction(raw);
      await db.transaction(async () => {
        if (!(await jobAlive(job.id))) return; // texto editado enquanto a IA respondia: descarta
        await replaceExtraction(db, note.id, extraction);
        await advanceJob(job, 'embed');
      });
      return;
    }

    // embed
    const chunks = chunkNote(note.title ?? '', note.text);
    const vectors = await ai.embedder.embed(chunks);
    await db.transaction(async () => {
      if (!(await jobAlive(job.id))) return;
      await db.run('DELETE FROM chunks WHERE note_id = ?', [note.id]);
      for (let i = 0; i < chunks.length; i++) {
        await db.run('INSERT INTO chunks(id,note_id,ord,text,embedding) VALUES(?,?,?,?,?)', [
          newId(),
          note.id,
          i,
          chunks[i],
          encodeEmbedding(vectors[i]),
        ]);
      }
      await setNoteFields(db, note.id, { status: 'ready', error: null });
      await advanceJob(job, null);
    });
  }

  async function recordFailure(job: JobRow, err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const attempts = job.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await db.transaction(async () => {
        await db.run('DELETE FROM jobs WHERE id = ?', [job.id]);
        await setNoteFields(db, job.note_id, { status: 'failed', error: message });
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

    async runOnce(): Promise<RunResult> {
      if (running) return { processed: 0, paused: null };
      running = true;
      let processed = 0;
      try {
        for (;;) {
          const job = await db.get<JobRow>(
            'SELECT id, note_id, step, attempts FROM jobs WHERE next_run_at <= ? ORDER BY next_run_at, rowid LIMIT 1',
            [now().toISOString()],
          );
          if (!job) return { processed, paused: null };
          const ai = deps.ai();
          if (!ai) return { processed, paused: 'no_key' };
          try {
            await runStep(job, ai);
            processed++;
          } catch (err) {
            if (err instanceof AiError && err.kind === 'auth') {
              await setNoteFields(db, job.note_id, { status: 'pending' });
              return { processed, paused: 'auth' };
            }
            await recordFailure(job, err);
            if (err instanceof AiError && err.kind === 'network') return { processed, paused: 'network' };
          }
        }
      } finally {
        running = false;
      }
    },
  };
}

export type Processor = ReturnType<typeof createProcessor>;
