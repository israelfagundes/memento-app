import { createTestDb } from '@/db/testing';
import type { SqlDb } from '@/db/types';

import {
  clearAudioBefore,
  createNote,
  deleteAction,
  deleteDate,
  deleteNote,
  getNote,
  listNotes,
  replaceExtraction,
  setActionDone,
  setNoteFields,
  updateAction,
  updateDate,
  updateNoteText,
} from './notes';
import type { Extraction } from './types';

const ext = (p: Partial<Extraction> = {}): Extraction => ({
  title: 'T',
  kind: 'task',
  dates: [],
  actions: [],
  people: [],
  ...p,
});

let db: SqlDb;
beforeEach(async () => {
  db = await createTestDb();
});

test('createNote de texto cria pending com createdAt === updatedAt', async () => {
  const n = await createNote(db, { source: 'text', text: 'oi', now: new Date('2026-11-24T17:32:00Z') });
  expect(n.status).toBe('pending');
  expect(n.source).toBe('text');
  expect(n.createdAt).toBe('2026-11-24T14:32:00-03:00');
  expect(n.updatedAt).toBe(n.createdAt);
  expect(n.audioPath).toBeNull();
});

test('createNote de voz guarda áudio e texto vazio', async () => {
  const n = await createNote(db, { source: 'voice', audioPath: 'file:///a.m4a', audioDurationMs: 1200 });
  expect(n.text).toBe('');
  expect(n.audioPath).toBe('file:///a.m4a');
  expect(n.audioDurationMs).toBe(1200);
});

test('listNotes ordena da mais recente, busca e filtra', async () => {
  const a = await createNote(db, { source: 'text', text: 'levar o carro', now: new Date('2026-11-20T12:00:00Z') });
  const b = await createNote(db, { source: 'text', text: 'ideia de app', now: new Date('2026-11-22T12:00:00Z') });
  await setNoteFields(db, b.id, { title: 'Memento', kind: 'idea' });
  expect((await listNotes(db)).map((n) => n.id)).toEqual([b.id, a.id]);
  expect((await listNotes(db, { search: 'carro' })).map((n) => n.id)).toEqual([a.id]);
  expect((await listNotes(db, { search: 'memento' })).map((n) => n.id)).toEqual([b.id]);
  expect((await listNotes(db, { kind: 'idea' })).map((n) => n.id)).toEqual([b.id]);
});

test('getNote devolve datas, ações (done booleano) e pessoas', async () => {
  const n = await createNote(db, { source: 'text', text: 'x' });
  await replaceExtraction(
    db,
    n.id,
    ext({
      dates: [{ date: '2026-11-27', time: '10:00', label: 'sexta' }],
      actions: [{ text: 'Ligar', dueDate: '2026-11-27' }],
      people: ['Ana'],
    }),
  );
  const d = (await getNote(db, n.id))!;
  expect(d.dates).toEqual([{ id: expect.any(String), noteId: n.id, date: '2026-11-27', time: '10:00', label: 'sexta' }]);
  expect(d.actions).toEqual([{ id: expect.any(String), noteId: n.id, text: 'Ligar', dueDate: '2026-11-27', done: false, doneAt: null }]);
  expect(d.people).toEqual(['Ana']);
  expect(d.title).toBe('T');
  expect(d.kind).toBe('task');
  expect(await getNote(db, 'nope')).toBeNull();
});

test('replaceExtraction preserva done quando a ação normalizada é igual', async () => {
  const n = await createNote(db, { source: 'text', text: 'x' });
  await replaceExtraction(db, n.id, ext({ actions: [{ text: 'Ligar pro contador', dueDate: null }] }));
  const a = (await getNote(db, n.id))!.actions[0];
  await setActionDone(db, a.id, true);
  await replaceExtraction(
    db,
    n.id,
    ext({
      actions: [
        { text: 'ligar pro contador ', dueDate: '2026-11-26' },
        { text: 'Pagar DAS', dueDate: null },
      ],
    }),
  );
  const acts = (await getNote(db, n.id))!.actions;
  expect(acts.find((x) => x.text.startsWith('ligar'))!.done).toBe(true);
  expect(acts.find((x) => x.text === 'Pagar DAS')!.done).toBe(false);
});

test('updateNoteText muda texto e updated_at', async () => {
  const n = await createNote(db, { source: 'text', text: 'a', now: new Date('2026-11-20T12:00:00Z') });
  await updateNoteText(db, n.id, 'b', new Date('2026-11-21T12:00:00Z'));
  const d = (await getNote(db, n.id))!;
  expect(d.text).toBe('b');
  expect(d.updatedAt).toBe('2026-11-21T09:00:00-03:00');
});

test('setActionDone grava doneAt e desfaz', async () => {
  const n = await createNote(db, { source: 'text', text: 'x' });
  await replaceExtraction(db, n.id, ext({ actions: [{ text: 'A', dueDate: null }] }));
  const a = (await getNote(db, n.id))!.actions[0];
  await setActionDone(db, a.id, true, new Date('2026-11-21T12:00:00Z'));
  expect((await getNote(db, n.id))!.actions[0]).toMatchObject({ done: true, doneAt: '2026-11-21T09:00:00-03:00' });
  await setActionDone(db, a.id, false);
  expect((await getNote(db, n.id))!.actions[0]).toMatchObject({ done: false, doneAt: null });
});

test('updateAction, deleteAction, updateDate, deleteDate', async () => {
  const n = await createNote(db, { source: 'text', text: 'x' });
  await replaceExtraction(
    db,
    n.id,
    ext({
      dates: [{ date: '2026-11-27', time: null, label: 'sexta' }],
      actions: [{ text: 'A', dueDate: null }],
    }),
  );
  let d = (await getNote(db, n.id))!;
  await updateAction(db, d.actions[0].id, { text: 'B', dueDate: '2026-12-01' });
  await updateDate(db, d.dates[0].id, { date: '2026-11-30', time: '09:00' });
  d = (await getNote(db, n.id))!;
  expect(d.actions[0]).toMatchObject({ text: 'B', dueDate: '2026-12-01' });
  expect(d.dates[0]).toMatchObject({ date: '2026-11-30', time: '09:00' });
  await deleteAction(db, d.actions[0].id);
  await deleteDate(db, d.dates[0].id);
  d = (await getNote(db, n.id))!;
  expect(d.actions).toEqual([]);
  expect(d.dates).toEqual([]);
});

test('deleteNote devolve audioPath e remove filhos', async () => {
  const n = await createNote(db, { source: 'voice', audioPath: 'file:///a.m4a' });
  await replaceExtraction(db, n.id, ext({ people: ['Ana'] }));
  expect(await deleteNote(db, n.id)).toEqual({ audioPath: 'file:///a.m4a' });
  expect(await getNote(db, n.id)).toBeNull();
  expect(await db.all('SELECT * FROM note_people')).toEqual([]);
});

test('clearAudioBefore zera audio_path de notas antigas e devolve os caminhos', async () => {
  const old = await createNote(db, { source: 'voice', audioPath: 'file:///old.m4a', text: 'velha', now: new Date('2026-08-01T12:00:00Z') });
  await setNoteFields(db, old.id, { status: 'ready' });
  const recent = await createNote(db, {
    source: 'voice',
    audioPath: 'file:///new.m4a',
    text: 'nova',
    now: new Date('2026-11-20T12:00:00Z'),
  });
  expect(await clearAudioBefore(db, '2026-10-01')).toEqual(['file:///old.m4a']);
  expect((await getNote(db, old.id))!).toMatchObject({ audioPath: null, text: 'velha' });
  expect((await getNote(db, recent.id))!.audioPath).toBe('file:///new.m4a');
});

test('clearAudioBefore não mexe em notas ainda não transcritas (pending/failed)', async () => {
  const pending = await createNote(db, { source: 'voice', audioPath: 'file:///p.m4a', now: new Date('2026-08-01T12:00:00Z') });
  const ready = await createNote(db, { source: 'voice', audioPath: 'file:///r.m4a', text: 'ok', now: new Date('2026-08-01T12:00:00Z') });
  await setNoteFields(db, ready.id, { status: 'ready' });
  expect(await clearAudioBefore(db, '2026-10-01')).toEqual(['file:///r.m4a']);
  expect((await getNote(db, pending.id))!.audioPath).toBe('file:///p.m4a');
});
