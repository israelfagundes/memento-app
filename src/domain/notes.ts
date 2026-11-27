import type { SqlDb, SqlParam } from '@/db/types';
import { newId } from '@/lib/id';
import { nowIso } from '@/lib/time';

import type { Extraction, Note, NoteAction, NoteDate, NoteDetail, NoteKind } from './types';

type NoteRow = {
  id: string;
  created_at: string;
  updated_at: string;
  source: 'voice' | 'text';
  audio_path: string | null;
  audio_duration_ms: number | null;
  text: string;
  title: string | null;
  kind: NoteKind | null;
  status: Note['status'];
  error: string | null;
};

const toNote = (r: NoteRow): Note => ({
  id: r.id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  source: r.source,
  audioPath: r.audio_path,
  audioDurationMs: r.audio_duration_ms,
  text: r.text,
  title: r.title,
  kind: r.kind,
  status: r.status,
  error: r.error,
});

/** Chave para comparar ações entre extrações: trim, minúsculas, sem acentos. */
export function actionKey(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export async function createNote(
  db: SqlDb,
  input: { source: 'voice' | 'text'; text?: string; audioPath?: string; audioDurationMs?: number; now?: Date },
): Promise<Note> {
  const ts = nowIso(input.now);
  const note: Note = {
    id: newId(),
    createdAt: ts,
    updatedAt: ts,
    source: input.source,
    audioPath: input.audioPath ?? null,
    audioDurationMs: input.audioDurationMs ?? null,
    text: input.text ?? '',
    title: null,
    kind: null,
    status: 'pending',
    error: null,
  };
  await db.run(
    `INSERT INTO notes(id,created_at,updated_at,source,audio_path,audio_duration_ms,text,status)
     VALUES(?,?,?,?,?,?,?,?)`,
    [note.id, ts, ts, note.source, note.audioPath, note.audioDurationMs, note.text, note.status],
  );
  return note;
}

export async function listNotes(db: SqlDb, opts: { search?: string; kind?: NoteKind } = {}): Promise<Note[]> {
  const where: string[] = [];
  const params: SqlParam[] = [];
  if (opts.search?.trim()) {
    where.push(`(text LIKE ? OR title LIKE ?)`);
    const like = `%${opts.search.trim()}%`;
    params.push(like, like);
  }
  if (opts.kind) {
    where.push('kind = ?');
    params.push(opts.kind);
  }
  const rows = await db.all<NoteRow>(
    `SELECT * FROM notes ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC`,
    params,
  );
  return rows.map(toNote);
}

export async function getNote(db: SqlDb, id: string): Promise<NoteDetail | null> {
  const row = await db.get<NoteRow>('SELECT * FROM notes WHERE id = ?', [id]);
  if (!row) return null;
  const dates = await db.all<{ id: string; note_id: string; date: string; time: string | null; label: string }>(
    'SELECT * FROM note_dates WHERE note_id = ? ORDER BY date, time',
    [id],
  );
  const actions = await db.all<{
    id: string;
    note_id: string;
    text: string;
    due_date: string | null;
    done: number;
    done_at: string | null;
  }>('SELECT * FROM note_actions WHERE note_id = ? ORDER BY rowid', [id]);
  const people = await db.all<{ name: string }>('SELECT name FROM note_people WHERE note_id = ? ORDER BY rowid', [id]);
  return {
    ...toNote(row),
    dates: dates.map((d): NoteDate => ({ id: d.id, noteId: d.note_id, date: d.date, time: d.time, label: d.label })),
    actions: actions.map((a): NoteAction => ({
      id: a.id,
      noteId: a.note_id,
      text: a.text,
      dueDate: a.due_date,
      done: a.done === 1,
      doneAt: a.done_at,
    })),
    people: people.map((p) => p.name),
  };
}

export async function updateNoteText(db: SqlDb, id: string, text: string, now?: Date): Promise<void> {
  await db.run('UPDATE notes SET text = ?, updated_at = ? WHERE id = ?', [text, nowIso(now), id]);
}

const FIELD_COLUMNS = { title: 'title', kind: 'kind', status: 'status', error: 'error', text: 'text' } as const;

export async function setNoteFields(
  db: SqlDb,
  id: string,
  fields: Partial<Pick<Note, 'title' | 'kind' | 'status' | 'error' | 'text'>>,
): Promise<void> {
  const keys = Object.keys(fields) as (keyof typeof FIELD_COLUMNS)[];
  if (!keys.length) return;
  await db.run(`UPDATE notes SET ${keys.map((k) => `${FIELD_COLUMNS[k]} = ?`).join(', ')} WHERE id = ?`, [
    ...keys.map((k) => (fields[k] ?? null) as SqlParam),
    id,
  ]);
}

export async function replaceExtraction(db: SqlDb, noteId: string, e: Extraction): Promise<void> {
  await db.transaction(async (tx) => {
    const old = await tx.all<{ text: string; done: number; done_at: string | null }>(
      'SELECT text, done, done_at FROM note_actions WHERE note_id = ?',
      [noteId],
    );
    const doneByKey = new Map(old.filter((a) => a.done === 1).map((a) => [actionKey(a.text), a.done_at]));
    await tx.run('DELETE FROM note_dates WHERE note_id = ?', [noteId]);
    await tx.run('DELETE FROM note_actions WHERE note_id = ?', [noteId]);
    await tx.run('DELETE FROM note_people WHERE note_id = ?', [noteId]);
    for (const d of e.dates) {
      await tx.run('INSERT INTO note_dates(id,note_id,date,time,label) VALUES(?,?,?,?,?)', [newId(), noteId, d.date, d.time, d.label]);
    }
    for (const a of e.actions) {
      const key = actionKey(a.text);
      const done = doneByKey.has(key);
      await tx.run('INSERT INTO note_actions(id,note_id,text,due_date,done,done_at) VALUES(?,?,?,?,?,?)', [
        newId(),
        noteId,
        a.text,
        a.dueDate,
        done ? 1 : 0,
        done ? (doneByKey.get(key) ?? null) : null,
      ]);
    }
    for (const p of e.people) {
      await tx.run('INSERT INTO note_people(note_id,name) VALUES(?,?)', [noteId, p]);
    }
    await setNoteFields(tx, noteId, { title: e.title, kind: e.kind });
  });
}

export async function setActionDone(db: SqlDb, actionId: string, done: boolean, now?: Date): Promise<void> {
  await db.run('UPDATE note_actions SET done = ?, done_at = ? WHERE id = ?', [done ? 1 : 0, done ? nowIso(now) : null, actionId]);
}

export async function updateAction(db: SqlDb, actionId: string, patch: { text?: string; dueDate?: string | null }): Promise<void> {
  if (patch.text !== undefined) await db.run('UPDATE note_actions SET text = ? WHERE id = ?', [patch.text, actionId]);
  if (patch.dueDate !== undefined) await db.run('UPDATE note_actions SET due_date = ? WHERE id = ?', [patch.dueDate, actionId]);
}

export async function deleteAction(db: SqlDb, actionId: string): Promise<void> {
  await db.run('DELETE FROM note_actions WHERE id = ?', [actionId]);
}

export async function updateDate(db: SqlDb, dateId: string, patch: { date?: string; time?: string | null }): Promise<void> {
  if (patch.date !== undefined) await db.run('UPDATE note_dates SET date = ? WHERE id = ?', [patch.date, dateId]);
  if (patch.time !== undefined) await db.run('UPDATE note_dates SET time = ? WHERE id = ?', [patch.time, dateId]);
}

export async function deleteDate(db: SqlDb, dateId: string): Promise<void> {
  await db.run('DELETE FROM note_dates WHERE id = ?', [dateId]);
}

export async function deleteNote(db: SqlDb, id: string): Promise<{ audioPath: string | null }> {
  const row = await db.get<{ audio_path: string | null }>('SELECT audio_path FROM notes WHERE id = ?', [id]);
  await db.run('DELETE FROM notes WHERE id = ?', [id]);
  return { audioPath: row?.audio_path ?? null };
}

/** Remove o vínculo de áudio das notas já processadas criadas antes de `beforeYmd` (mantém o texto; nunca toca em notas ainda não transcritas). Devolve os arquivos a apagar. */
export async function clearAudioBefore(db: SqlDb, beforeYmd: string): Promise<string[]> {
  const rows = await db.all<{ id: string; audio_path: string }>(
    "SELECT id, audio_path FROM notes WHERE audio_path IS NOT NULL AND status = 'ready' AND substr(created_at,1,10) < ?",
    [beforeYmd],
  );
  for (const r of rows) await db.run('UPDATE notes SET audio_path = NULL WHERE id = ?', [r.id]);
  return rows.map((r) => r.audio_path);
}
