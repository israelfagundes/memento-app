import { fakeEmbedder } from '@/ai/fakes';
import { createTestDb } from '@/db/testing';
import type { SqlDb } from '@/db/types';
import { newId } from '@/lib/id';

import { createNote, getNote, replaceExtraction, setActionDone } from './notes';
import { findByDateRange, fuse, searchNotes, vectorSearch } from './retrieval';
import type { Extraction } from './types';
import { encodeEmbedding } from './vector';

let db: SqlDb;
const embedder = fakeEmbedder();

beforeEach(async () => {
  db = await createTestDb();
  embedder.calls.length = 0;
});

async function note(text: string, e: Partial<Extraction> = {}, createdAt = new Date('2026-11-24T13:00:00Z')) {
  const n = await createNote(db, { source: 'text', text, now: createdAt });
  await replaceExtraction(db, n.id, { title: text.slice(0, 20), kind: 'other', dates: [], actions: [], people: [], ...e });
  const [v] = await embedder.embed([text]);
  await db.run('INSERT INTO chunks(id,note_id,ord,text,embedding) VALUES(?,?,?,?,?)', [newId(), n.id, 0, text, encodeEmbedding(v)]);
  return n.id;
}

const range = { from: '2026-11-27', to: '2026-11-27', dateField: 'mentioned' as const, includeDone: false };

test('findByDateRange mentioned: por note_dates e por due_date de ação', async () => {
  const a = await note('médico', { dates: [{ date: '2026-11-27', time: '10:00', label: 'sexta' }] });
  const b = await note('contador', { actions: [{ text: 'Ligar', dueDate: '2026-11-27' }] });
  await note('fora', { dates: [{ date: '2026-11-28', time: null, label: 'sábado' }] });
  expect((await findByDateRange(db, range)).sort()).toEqual([a, b].sort());
});

test('findByDateRange ignora ação feita quando includeDone=false', async () => {
  const b = await note('contador', { actions: [{ text: 'Ligar', dueDate: '2026-11-27' }] });
  const act = (await getNote(db, b))!.actions[0];
  await setActionDone(db, act.id, true);
  expect(await findByDateRange(db, range)).toEqual([]);
  expect(await findByDateRange(db, { ...range, includeDone: true })).toEqual([b]);
});

test('findByDateRange created usa a data local de criação', async () => {
  const a = await note('ontem à noite', {}, new Date('2026-11-27T02:30:00Z')); // 26/11 23:30 local
  await note('hoje', {}, new Date('2026-11-27T12:00:00Z'));
  expect(await findByDateRange(db, { from: '2026-11-26', to: '2026-11-26', dateField: 'created', includeDone: false })).toEqual([a]);
});

test('findByDateRange ordena por data ascendente', async () => {
  const late = await note('b', { dates: [{ date: '2026-11-29', time: null, label: '' }] });
  const early = await note('a', { dates: [{ date: '2026-11-27', time: null, label: '' }] });
  expect(await findByDateRange(db, { ...range, to: '2026-11-30' })).toEqual([early, late]);
});

test('vectorSearch: no máximo k, sem repetir nota, score decrescente', async () => {
  const ids = [];
  for (let i = 0; i < 10; i++) ids.push(await note(`carro revisão oficina ${i}`));
  const extra = await db.get<{ note_id: string }>('SELECT note_id FROM chunks LIMIT 1');
  const [v2] = await embedder.embed(['carro revisão oficina segunda parte']);
  await db.run('INSERT INTO chunks(id,note_id,ord,text,embedding) VALUES(?,?,?,?,?)', [
    newId(),
    extra!.note_id,
    1,
    'x',
    encodeEmbedding(v2),
  ]);
  const [q] = await embedder.embed(['revisão do carro']);
  const hits = await vectorSearch(db, q, 8);
  expect(hits.length).toBe(8);
  expect(new Set(hits.map((h) => h.noteId)).size).toBe(8);
  for (let i = 1; i < hits.length; i++) expect(hits[i - 1].score).toBeGreaterThanOrEqual(hits[i].score);
});

test('fuse prioriza datas, sem duplicar, com limite', () => {
  expect(
    fuse(
      ['a', 'b'],
      [
        { noteId: 'b', score: 0.9 },
        { noteId: 'c', score: 0.8 },
      ],
    ),
  ).toEqual(['a', 'b', 'c']);
  const many = Array.from({ length: 20 }, (_, i) => `d${i}`);
  expect(fuse(many, [])).toHaveLength(12);
  expect(fuse(many, [], 5)).toHaveLength(5);
});

test('searchNotes só com período não chama o embedder', async () => {
  const a = await note('médico', { dates: [{ date: '2026-11-27', time: null, label: 'sexta' }] });
  embedder.calls.length = 0;
  const r = await searchNotes({ db, embedder }, { from: '2026-11-27', to: '2026-11-27' });
  expect(r.map((n) => n.id)).toEqual([a]);
  expect(embedder.calls).toHaveLength(0);
});

test('searchNotes só com query não filtra por data', async () => {
  const a = await note('comprar pão integral', { dates: [{ date: '2026-12-25', time: null, label: '' }] });
  await note('reunião de trabalho');
  const r = await searchNotes({ db, embedder }, { query: 'pão' });
  expect(r[0].id).toBe(a);
});

test('searchNotes sem query e sem período devolve as mais recentes (até 12)', async () => {
  for (let i = 0; i < 14; i++) await note(`n${i}`, {}, new Date(Date.UTC(2026, 10, 1 + i, 12)));
  const r = await searchNotes({ db, embedder }, {});
  expect(r).toHaveLength(12);
  expect(r[0].text).toBe('n13');
});

test('searchNotes: from sem to vira dia único; data inválida ignora período', async () => {
  const a = await note('médico', { dates: [{ date: '2026-11-27', time: null, label: '' }] });
  await note('outro', { dates: [{ date: '2026-11-28', time: null, label: '' }] });
  expect((await searchNotes({ db, embedder }, { from: '2026-11-27' })).map((n) => n.id)).toEqual([a]);
  expect(await searchNotes({ db, embedder }, { from: '2026-02-30' })).toHaveLength(2);
});

test('cenário de aceite 2: nota de terça sobre sexta aparece na sexta', async () => {
  const a = await note(
    'sexta preciso levar o carro na revisão',
    {
      dates: [{ date: '2026-11-27', time: null, label: 'sexta' }],
      actions: [{ text: 'Levar o carro na revisão', dueDate: '2026-11-27' }],
    },
    new Date('2026-11-24T13:00:00Z'),
  );
  const r = await searchNotes({ db, embedder }, { from: '2026-11-27', to: '2026-11-27', query: 'o que preciso fazer' });
  expect(r.map((n) => n.id)).toContain(a);
  expect(r[0].id).toBe(a);
});
