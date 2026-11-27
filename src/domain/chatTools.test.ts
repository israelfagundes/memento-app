import { fakeEmbedder } from '@/ai/fakes';
import { createTestDb } from '@/db/testing';
import type { SqlDb } from '@/db/types';

import { runReadTool, serializeNotesForLlm, TOOL_DEFS, WRITE_TOOLS } from './chatTools';
import { createNote, getNote, replaceExtraction, setActionDone } from './notes';

let db: SqlDb;
const embedder = fakeEmbedder();
const now = new Date('2026-11-27T12:00:00Z'); // sexta 09:00 local

beforeEach(async () => {
  db = await createTestDb();
});

async function sampleNote(text = 'sexta preciso levar o carro na revisão') {
  const n = await createNote(db, { source: 'text', text, now: new Date('2026-11-24T17:32:00Z') });
  await replaceExtraction(db, n.id, {
    title: 'Revisão do carro',
    kind: 'task',
    dates: [{ date: '2026-11-27', time: '10:00', label: 'sexta' }],
    actions: [
      { text: 'Levar o carro', dueDate: '2026-11-27' },
      { text: 'Pagar DAS', dueDate: null },
    ],
    people: ['Ana'],
  });
  return (await getNote(db, n.id))!;
}

test('TOOL_DEFS tem os 6 nomes e nenhuma ferramenta de apagar', () => {
  expect(TOOL_DEFS.map((t) => t.name).sort()).toEqual([
    'buscar_notas',
    'criar_nota',
    'editar_data',
    'editar_nota',
    'marcar_acao',
    'ver_nota',
  ]);
  expect(TOOL_DEFS.some((t) => /apagar|delete|remover/i.test(t.name))).toBe(false);
  expect([...WRITE_TOOLS].sort()).toEqual(['criar_nota', 'editar_data', 'editar_nota', 'marcar_acao']);
});

test('serializeNotesForLlm inclui id, quando foi criada, título, texto, datas e ações com estado', async () => {
  const n = await sampleNote();
  await setActionDone(db, n.actions[1].id, true);
  const s = serializeNotesForLlm([(await getNote(db, n.id))!], now);
  expect(s).toContain(n.id);
  expect(s).toContain('criada em terça, 24/11, 14:32 (há 3 dias)');
  expect(s).toContain('Revisão do carro');
  expect(s).toContain('sexta preciso levar o carro na revisão');
  expect(s).toContain(n.dates[0].id);
  expect(s).toContain('2026-11-27 10:00');
  expect(s).toContain(`${n.actions[0].id}`);
  expect(s).toMatch(/\[pendente\] Levar o carro/);
  expect(s).toMatch(/\[feito\] Pagar DAS/);
  expect(s).toContain('Ana');
});

test('serializeNotesForLlm trunca texto longo e trata lista vazia', async () => {
  const n = await sampleNote('a'.repeat(2000));
  const s = serializeNotesForLlm([n], now);
  expect(s).toContain('a'.repeat(1500) + '…');
  expect(s).not.toContain('a'.repeat(1501));
  expect(serializeNotesForLlm([], now)).toBe('(nenhuma nota encontrada)');
});

test('serializeNotesForLlm: hoje e ontem', async () => {
  const n = await createNote(db, { source: 'text', text: 'x', now: new Date('2026-11-27T11:00:00Z') });
  expect(serializeNotesForLlm([(await getNote(db, n.id))!], now)).toContain('(hoje)');
  const m = await createNote(db, { source: 'text', text: 'y', now: new Date('2026-11-26T11:00:00Z') });
  expect(serializeNotesForLlm([(await getNote(db, m.id))!], now)).toContain('(ontem)');
});

test('buscar_notas com "de" só vira dia único e devolve noteIds', async () => {
  const n = await sampleNote();
  const r = await runReadTool({ db, embedder, now }, { id: 'c1', name: 'buscar_notas', arguments: '{"de":"2026-11-27"}' });
  expect(r.noteIds).toEqual([n.id]);
  expect(r.content).toContain('Revisão do carro');
});

test('buscar_notas com campo_data criada', async () => {
  const n = await sampleNote();
  const r = await runReadTool(
    { db, embedder, now },
    { id: 'c1', name: 'buscar_notas', arguments: '{"de":"2026-11-24","campo_data":"criada"}' },
  );
  expect(r.noteIds).toEqual([n.id]);
});

test('ver_nota inexistente e argumentos inválidos não lançam', async () => {
  const a = await runReadTool({ db, embedder, now }, { id: 'c1', name: 'ver_nota', arguments: '{"id":"nope"}' });
  expect(a).toEqual({ content: expect.stringContaining('nota não encontrada'), noteIds: [] });
  const b = await runReadTool({ db, embedder, now }, { id: 'c2', name: 'ver_nota', arguments: '{oops' });
  expect(b).toEqual({ content: expect.stringContaining('argumentos inválidos'), noteIds: [] });
});

test('ver_nota existente devolve a nota', async () => {
  const n = await sampleNote();
  const r = await runReadTool({ db, embedder, now }, { id: 'c1', name: 'ver_nota', arguments: JSON.stringify({ id: n.id }) });
  expect(r.noteIds).toEqual([n.id]);
  expect(r.content).toContain('Revisão do carro');
});
