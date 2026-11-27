import { createTestDb } from '@/db/testing';
import type { SqlDb } from '@/db/types';

import { createNote, deleteNote, getNote, listNotes, replaceExtraction } from './notes';
import { attachProposals, cancelProposal, confirmProposal, createProposal, listProposals, type Proposal } from './proposals';

let db: SqlDb;
const processor = { submitNote: jest.fn(async () => {}), resubmitAfterEdit: jest.fn(async () => {}) };
const conv = 'c1';

beforeEach(async () => {
  db = await createTestDb();
  processor.submitNote.mockClear();
  processor.resubmitAfterEdit.mockClear();
  await db.run("INSERT INTO conversations(id,created_at) VALUES('c1','2026-11-27T09:00:00-03:00')");
});

async function noteWithAction() {
  const n = await createNote(db, { source: 'text', text: 'ligar pro contador' });
  await replaceExtraction(db, n.id, {
    title: 'Contador',
    kind: 'task',
    dates: [{ date: '2026-11-27', time: null, label: 'sexta' }],
    actions: [{ text: 'Ligar pro contador', dueDate: null }],
    people: [],
  });
  return (await getNote(db, n.id))!;
}

const ok = (p: Proposal | { error: string }) => {
  if ('error' in p) throw new Error(p.error);
  return p;
};

test('marcar_acao cria proposta pending com summary', async () => {
  const n = await noteWithAction();
  const p = ok(await createProposal(db, { conversationId: conv, tool: 'marcar_acao', args: { acao_id: n.actions[0].id, feita: true } }));
  expect(p).toMatchObject({ status: 'pending', summary: "Marcar 'Ligar pro contador' como feita", messageId: null });
});

test('marcar_acao com id inexistente devolve erro e não cria nada', async () => {
  const r = await createProposal(db, { conversationId: conv, tool: 'marcar_acao', args: { acao_id: 'nope', feita: true } });
  expect(r).toEqual({ error: expect.any(String) });
  expect(await db.all('SELECT * FROM proposals')).toEqual([]);
});

test('validação de argumentos das outras ferramentas', async () => {
  expect(await createProposal(db, { conversationId: conv, tool: 'criar_nota', args: { texto: '  ' } })).toHaveProperty('error');
  expect(await createProposal(db, { conversationId: conv, tool: 'editar_nota', args: { id: 'nope', novo_texto: 'x' } })).toHaveProperty(
    'error',
  );
  const n = await noteWithAction();
  expect(
    await createProposal(db, { conversationId: conv, tool: 'editar_data', args: { data_id: n.dates[0].id, data: '2026-02-30' } }),
  ).toHaveProperty('error');
  expect(
    await createProposal(db, {
      conversationId: conv,
      tool: 'editar_data',
      args: { data_id: n.dates[0].id, data: '2026-11-30', hora: '25:00' },
    }),
  ).toHaveProperty('error');
});

test('confirmar marcar_acao deixa a ação feita', async () => {
  const n = await noteWithAction();
  const p = ok(await createProposal(db, { conversationId: conv, tool: 'marcar_acao', args: { acao_id: n.actions[0].id, feita: true } }));
  const r = await confirmProposal({ db, processor }, p.id);
  expect(r.status).toBe('confirmed');
  expect(r.resolvedAt).not.toBeNull();
  expect((await getNote(db, n.id))!.actions[0].done).toBe(true);
});

test('confirmar criar_nota cria nota e manda para a fila; confirmar 2x não duplica', async () => {
  const p = ok(await createProposal(db, { conversationId: conv, tool: 'criar_nota', args: { texto: 'comprar pão' } }));
  expect(p.summary).toBe('Criar nota: "comprar pão"');
  await confirmProposal({ db, processor }, p.id);
  await confirmProposal({ db, processor }, p.id);
  const notes = await listNotes(db);
  expect(notes.filter((x) => x.text === 'comprar pão')).toHaveLength(1);
  expect(processor.submitNote).toHaveBeenCalledTimes(1);
});

test('confirmar 2x em paralelo também não duplica', async () => {
  const p = ok(await createProposal(db, { conversationId: conv, tool: 'criar_nota', args: { texto: 'pão' } }));
  await Promise.all([confirmProposal({ db, processor }, p.id), confirmProposal({ db, processor }, p.id)]);
  expect((await listNotes(db)).filter((x) => x.text === 'pão')).toHaveLength(1);
});

test('confirmar editar_nota atualiza texto e reprocessa', async () => {
  const n = await noteWithAction();
  const p = ok(
    await createProposal(db, { conversationId: conv, tool: 'editar_nota', args: { id: n.id, novo_texto: 'ligar pro contador segunda' } }),
  );
  await confirmProposal({ db, processor }, p.id);
  expect((await getNote(db, n.id))!.text).toBe('ligar pro contador segunda');
  expect(processor.resubmitAfterEdit).toHaveBeenCalledWith(n.id);
});

test('confirmar editar_data atualiza a data', async () => {
  const n = await noteWithAction();
  const p = ok(
    await createProposal(db, {
      conversationId: conv,
      tool: 'editar_data',
      args: { data_id: n.dates[0].id, data: '2026-11-30', hora: '09:00' },
    }),
  );
  expect(p.summary).toBe('Mudar a data "sexta" para 30/11 às 09:00');
  await confirmProposal({ db, processor }, p.id);
  expect((await getNote(db, n.id))!.dates[0]).toMatchObject({ date: '2026-11-30', time: '09:00' });
});

test('cancelar não tem efeito e confirmar depois não faz nada', async () => {
  const n = await noteWithAction();
  const p = ok(await createProposal(db, { conversationId: conv, tool: 'marcar_acao', args: { acao_id: n.actions[0].id, feita: true } }));
  expect((await cancelProposal(db, p.id)).status).toBe('cancelled');
  expect((await confirmProposal({ db, processor }, p.id)).status).toBe('cancelled');
  expect((await getNote(db, n.id))!.actions[0].done).toBe(false);
});

test('alvo apagado entre proposta e confirmação vira failed', async () => {
  const n = await noteWithAction();
  const p = ok(await createProposal(db, { conversationId: conv, tool: 'editar_nota', args: { id: n.id, novo_texto: 'x' } }));
  await deleteNote(db, n.id);
  expect((await confirmProposal({ db, processor }, p.id)).status).toBe('failed');
});

test('attachProposals e listProposals', async () => {
  const p = ok(await createProposal(db, { conversationId: conv, tool: 'criar_nota', args: { texto: 'pão' } }));
  await db.run("INSERT INTO messages(id,conversation_id,role,content,created_at) VALUES('m1','c1','assistant','ok','x')");
  await attachProposals(db, [p.id], 'm1');
  expect((await listProposals(db, 'm1')).map((x) => x.id)).toEqual([p.id]);
});

test('editar_data sem hora preserva o horário existente; hora null limpa', async () => {
  const n = await createNote(db, { source: 'text', text: 'revisão sexta às 10h' });
  await replaceExtraction(db, n.id, {
    title: 'Revisão',
    kind: 'reminder',
    dates: [{ date: '2026-11-27', time: '10:00', label: 'sexta às 10h' }],
    actions: [],
    people: [],
  });
  const dateId = (await getNote(db, n.id))!.dates[0].id;
  const keep = ok(await createProposal(db, { conversationId: conv, tool: 'editar_data', args: { data_id: dateId, data: '2026-11-30' } }));
  expect(keep.summary).toBe('Mudar a data "sexta às 10h" para 30/11 às 10:00');
  await confirmProposal({ db, processor }, keep.id);
  expect((await getNote(db, n.id))!.dates[0]).toMatchObject({ date: '2026-11-30', time: '10:00' });
  const clear = ok(
    await createProposal(db, { conversationId: conv, tool: 'editar_data', args: { data_id: dateId, data: '2026-12-01', hora: null } }),
  );
  expect(clear.summary).toBe('Mudar a data "sexta às 10h" para 01/12 (sem horário)');
  await confirmProposal({ db, processor }, clear.id);
  expect((await getNote(db, n.id))!.dates[0]).toMatchObject({ date: '2026-12-01', time: null });
});
