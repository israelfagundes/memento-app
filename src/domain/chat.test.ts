import { fakeEmbedder, fakeLLM } from '@/ai/fakes';
import { AiError, type LLM, type LlmChunk } from '@/ai/ports';
import { createTestDb } from '@/db/testing';
import type { SqlDb } from '@/db/types';

import {
  CHAT_SYSTEM_PROMPT,
  deleteConversation,
  getMessages,
  listConversations,
  MAX_TOOL_ROUNDS,
  parseCitations,
  sendMessage,
  type ChatEvent,
} from './chat';
import { createNote, getNote, replaceExtraction } from './notes';
import { listProposals } from './proposals';

let db: SqlDb;
const embedder = fakeEmbedder();
const processor = { submitNote: jest.fn(async () => {}), resubmitAfterEdit: jest.fn(async () => {}) };
const now = () => new Date('2026-11-27T12:00:00Z');

beforeEach(async () => {
  db = await createTestDb();
});

async function carNote() {
  const n = await createNote(db, { source: 'text', text: 'sexta levar o carro', now: new Date('2026-11-24T13:00:00Z') });
  await replaceExtraction(db, n.id, {
    title: 'Revisão do carro',
    kind: 'task',
    dates: [{ date: '2026-11-27', time: null, label: 'sexta' }],
    actions: [{ text: 'Levar o carro', dueDate: '2026-11-27' }],
    people: [],
  });
  return (await getNote(db, n.id))!;
}

async function collect(it: AsyncIterable<ChatEvent>) {
  const out: ChatEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

const toolCall = (name: string, args: unknown, id = 'c1'): LlmChunk => ({
  type: 'tool_call',
  call: { id, name, arguments: JSON.stringify(args) },
});
const text = (t: string): LlmChunk => ({ type: 'text', text: t });

test('system prompt tem data atual e as regras', () => {
  const s = CHAT_SYSTEM_PROMPT('2026-11-27T09:00:00-03:00');
  expect(s).toContain('sexta, 27/11/2026, 09:00');
  expect(s).toContain('Não use Markdown');
  for (const frag of ['só', 'fora', 'buscar_notas', 'quando', '[[note:', '[feito]', 'confirma', 'insight'])
    expect(s.toLowerCase()).toContain(frag.toLowerCase());
});

test('parseCitations', () => {
  expect(parseCitations('Leve o carro [[note:abc]] hoje.')).toEqual([
    { type: 'text', text: 'Leve o carro ' },
    { type: 'cite', noteId: 'abc' },
    { type: 'text', text: ' hoje.' },
  ]);
  expect(parseCitations('x [[note:]] y')).toEqual([{ type: 'text', text: 'x [[note:]] y' }]);
});

test('loop de leitura: busca, responde, filtra citações inventadas e persiste', async () => {
  const n = await carNote();
  const llm = fakeLLM({
    chat: (_a, round) =>
      round === 0
        ? [toolCall('buscar_notas', { de: '2026-11-27' })]
        : [text('Hoje: levar o carro '), text(`[[note:${n.id}]] [[note:inventado]]`)],
  });
  const events = await collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'o que tenho hoje?' }));
  expect(events.map((e) => e.type)).toEqual(['conversation', 'status', 'delta', 'delta', 'done']);
  const done = events.at(-1) as Extract<ChatEvent, { type: 'done' }>;
  expect(done.message.citedNoteIds).toEqual([n.id]);
  expect(done.message.content).toBe(`Hoje: levar o carro [[note:${n.id}]] [[note:inventado]]`);
  const second = llm.chatCalls[1].messages;
  expect(second.at(-2)).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'c1', name: 'buscar_notas' }] });
  expect(second.at(-1)).toMatchObject({ role: 'tool', toolCallId: 'c1' });
  expect((second.at(-1) as { content: string }).content).toContain('Revisão do carro');
  expect(llm.chatCalls[0].tools?.map((t) => t.name)).toContain('buscar_notas');
  const convs = await listConversations(db);
  expect(convs).toHaveLength(1);
  expect(convs[0].title).toBe('o que tenho hoje?');
  expect((await getMessages(db, convs[0].id)).map((m) => m.role)).toEqual(['user', 'assistant']);
});

test('ferramenta de escrita vira proposta, sem aplicar', async () => {
  const n = await carNote();
  const llm = fakeLLM({
    chat: (_a, round) =>
      round === 0 ? [toolCall('marcar_acao', { acao_id: n.actions[0].id, feita: true })] : [text('Proponho marcar como feita.')],
  });
  const events = await collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'já levei o carro' }));
  const prop = events.find((e) => e.type === 'proposal') as Extract<ChatEvent, { type: 'proposal' }>;
  expect(prop.proposal.status).toBe('pending');
  expect((llm.chatCalls[1].messages.at(-1) as { content: string }).content).toBe('proposta enviada ao usuário; aguardando confirmação');
  expect((await getNote(db, n.id))!.actions[0].done).toBe(false);
  const done = events.at(-1) as Extract<ChatEvent, { type: 'done' }>;
  expect((await listProposals(db, done.message.id)).map((p) => p.id)).toEqual([prop.proposal.id]);
});

test('proposta inválida devolve erro ao LLM e não emite proposal', async () => {
  const llm = fakeLLM({ chat: (_a, round) => (round === 0 ? [toolCall('marcar_acao', { acao_id: 'nope', feita: true })] : [text('ok')]) });
  const events = await collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'x' }));
  expect(events.some((e) => e.type === 'proposal')).toBe(false);
  expect((llm.chatCalls[1].messages.at(-1) as { content: string }).content).toMatch(/^erro:/);
});

test(`limite de ${MAX_TOOL_ROUNDS} rodadas com ferramentas + 1 final sem ferramentas`, async () => {
  const llm = fakeLLM({ chat: () => [toolCall('buscar_notas', {})] });
  await collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'x' }));
  expect(llm.chatCalls).toHaveLength(MAX_TOOL_ROUNDS + 1);
  expect(llm.chatCalls.at(-1)!.tools).toBeUndefined();
});

test('histórico: segunda mensagem leva a conversa anterior com o resultado das propostas', async () => {
  const n = await carNote();
  let first = true;
  const llm = fakeLLM({
    chat: (_a, round) => {
      if (first && round === 0) return [toolCall('marcar_acao', { acao_id: n.actions[0].id, feita: true })];
      if (first) {
        first = false;
        return [text('Proponho marcar.')];
      }
      return [text('Amanhã nada.')];
    },
  });
  const ev1 = await collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'já levei' }));
  const convId = (ev1[0] as Extract<ChatEvent, { type: 'conversation' }>).conversationId;
  await collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: convId, text: 'e amanhã?' }));
  const msgs = llm.chatCalls.at(-1)!.messages;
  expect(msgs[0]).toEqual({ role: 'user', content: 'já levei' });
  expect(msgs[1]).toEqual({ role: 'assistant', content: "Proponho marcar.\n[proposta: Marcar 'Levar o carro' como feita — pending]" });
  expect(msgs[2]).toEqual({ role: 'user', content: 'e amanhã?' });
});

test('sem notas: o loop roda e a resposta é persistida', async () => {
  const llm = fakeLLM({
    chat: (_a, round) => (round === 0 ? [toolCall('buscar_notas', { consulta: 'x' })] : [text('Não encontrei nada.')]),
  });
  await collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'x' }));
  expect((llm.chatCalls[1].messages.at(-1) as { content: string }).content).toBe('(nenhuma nota encontrada)');
});

test('erro no meio do stream persiste parcial e relança', async () => {
  const llm: LLM = {
    structured: async () => {
      throw new Error('n/a');
    },
    async *chat() {
      yield { type: 'text', text: 'Começando' };
      throw new AiError('network', 'caiu');
    },
  };
  const events: ChatEvent[] = [];
  await expect(
    (async () => {
      for await (const e of sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'x' })) events.push(e);
    })(),
  ).rejects.toMatchObject({ kind: 'network' });
  const convId = (events[0] as Extract<ChatEvent, { type: 'conversation' }>).conversationId;
  const msgs = await getMessages(db, convId);
  expect(msgs.at(-1)).toMatchObject({ role: 'assistant', content: 'Começando (resposta interrompida)' });
});

test('deleteConversation apaga mensagens', async () => {
  const llm = fakeLLM({ chat: () => [text('oi')] });
  const ev = await collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'x' }));
  const id = (ev[0] as Extract<ChatEvent, { type: 'conversation' }>).conversationId;
  await deleteConversation(db, id);
  expect(await listConversations(db)).toEqual([]);
  expect(await db.all('SELECT * FROM messages')).toEqual([]);
});

test('timeout antes do primeiro texto: tenta a rodada de novo uma vez', async () => {
  let calls = 0;
  const llm: LLM = {
    structured: async () => {
      throw new Error('n/a');
    },
    async *chat() {
      calls++;
      if (calls === 1) throw new AiError('timeout', 'sem resposta');
      yield { type: 'text', text: 'ok' };
    },
  };
  const events = await collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'x' }));
  expect(calls).toBe(2);
  expect((events.at(-1) as Extract<ChatEvent, { type: 'done' }>).message.content).toBe('ok');
});

test('timeout depois de texto parcial não repete (evita duplicar) e relança', async () => {
  let calls = 0;
  const llm: LLM = {
    structured: async () => {
      throw new Error('n/a');
    },
    async *chat() {
      calls++;
      yield { type: 'text', text: 'Começ' };
      throw new AiError('timeout', 'parou');
    },
  };
  await expect(collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'x' }))).rejects.toMatchObject({
    kind: 'timeout',
  });
  expect(calls).toBe(1);
});

test('dois timeouts seguidos antes do texto: desiste e relança', async () => {
  let calls = 0;
  const llm: LLM = {
    structured: async () => {
      throw new Error('n/a');
    },
    async *chat() {
      calls++;
      throw new AiError('timeout', 'sem resposta');
    },
  };
  await expect(collect(sendMessage({ db, llm, embedder, processor, now }, { conversationId: null, text: 'x' }))).rejects.toMatchObject({
    kind: 'timeout',
  });
  expect(calls).toBe(2);
});

test('system prompt traz o calendário pronto (o modelo não precisa fazer conta de datas)', () => {
  const s = CHAT_SYSTEM_PROMPT('2026-11-27T20:40:00-03:00');
  expect(s).toContain('2026-11-27 = sexta (hoje)');
  expect(s).toContain('2026-11-28 = sábado (amanhã)');
  expect(s).toContain('2026-11-26 = quinta (ontem)');
});
