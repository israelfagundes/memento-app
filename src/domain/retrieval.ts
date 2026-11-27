// Busca híbrida: filtro estruturado por data + busca vetorial (spec §4.3, ferramenta buscar_notas).
import type { Embedder } from '@/ai/ports';
import type { SqlDb } from '@/db/types';
import { isValidYmd } from '@/lib/time';

import { getNote } from './notes';
import type { NoteDetail } from './types';
import { cosine, decodeEmbedding } from './vector';

export const VECTOR_TOP_K = 8;
export const MAX_NOTES = 12;

export interface SearchParams {
  query?: string;
  from?: string;
  to?: string;
  dateField?: 'mentioned' | 'created';
  includeDone?: boolean;
  limit?: number;
}

export async function findByDateRange(
  db: SqlDb,
  p: { from: string; to: string; dateField: 'mentioned' | 'created'; includeDone: boolean },
): Promise<string[]> {
  if (p.dateField === 'created') {
    const rows = await db.all<{ id: string }>('SELECT id FROM notes WHERE substr(created_at,1,10) BETWEEN ? AND ? ORDER BY created_at', [
      p.from,
      p.to,
    ]);
    return rows.map((r) => r.id);
  }
  const rows = await db.all<{ note_id: string; d: string }>(
    `SELECT note_id, MIN(d) AS d FROM (
       SELECT note_id, date AS d FROM note_dates WHERE date BETWEEN ? AND ?
       UNION ALL
       SELECT note_id, due_date AS d FROM note_actions WHERE due_date BETWEEN ? AND ? ${p.includeDone ? '' : 'AND done = 0'}
     ) GROUP BY note_id ORDER BY d, note_id`,
    [p.from, p.to, p.from, p.to],
  );
  return rows.map((r) => r.note_id);
}

export async function vectorSearch(db: SqlDb, query: Float32Array, k = VECTOR_TOP_K): Promise<{ noteId: string; score: number }[]> {
  const rows = await db.all<{ note_id: string; embedding: Uint8Array }>('SELECT note_id, embedding FROM chunks');
  const best = new Map<string, number>();
  for (const r of rows) {
    const s = cosine(query, decodeEmbedding(r.embedding));
    if (s > (best.get(r.note_id) ?? -Infinity)) best.set(r.note_id, s);
  }
  return [...best.entries()]
    .map(([noteId, score]) => ({ noteId, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

export function fuse(dateIds: string[], hits: { noteId: string; score: number }[], limit = MAX_NOTES): string[] {
  const out: string[] = [];
  for (const id of [...dateIds, ...hits.map((h) => h.noteId)]) {
    if (out.length >= limit) break;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export async function searchNotes(d: { db: SqlDb; embedder: Embedder }, p: SearchParams): Promise<NoteDetail[]> {
  const limit = Math.max(1, Math.min(p.limit ?? MAX_NOTES, MAX_NOTES));
  const from = isValidYmd(p.from) ? p.from : null;
  const to = from ? (isValidYmd(p.to) ? p.to : from) : null;
  const query = p.query?.trim();

  let ids: string[];
  if (!from && !query) {
    const rows = await d.db.all<{ id: string }>('SELECT id FROM notes ORDER BY created_at DESC LIMIT ?', [limit]);
    ids = rows.map((r) => r.id);
  } else {
    const dateIds =
      from && to
        ? await findByDateRange(d.db, {
            from,
            to: to < from ? from : to,
            dateField: p.dateField ?? 'mentioned',
            includeDone: p.includeDone ?? false,
          })
        : [];
    let hits: { noteId: string; score: number }[] = [];
    if (query) {
      const [v] = await d.embedder.embed([query]);
      hits = await vectorSearch(d.db, v);
    }
    ids = fuse(dateIds, hits, limit);
  }
  const notes = await Promise.all(ids.map((id) => getNote(d.db, id)));
  return notes.filter((n): n is NoteDetail => n !== null);
}
