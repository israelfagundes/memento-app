import { fakeEmbedder, fakeLLM, fakeTranscriber } from '@/ai/fakes';
import { AiError, type AiClients, type LLM } from '@/ai/ports';
import { createTestDb } from '@/db/testing';
import type { SqlDb } from '@/db/types';

import { createNote, getNote, updateNoteText } from './notes';
import { createProcessor } from './queue';

let db: SqlDb;
let clock: Date;
const now = () => clock;
const advance = (ms: number) => (clock = new Date(clock.getTime() + ms));

const extraction = {
  title: 'Revisão do carro',
  kind: 'task',
  dates: [{ date: '2026-11-27', time: null, label: 'sexta' }],
  actions: [{ text: 'Levar o carro na revisão', due_date: '2026-11-27' }],
  people: [],
};

function clients(over: Partial<AiClients> = {}): AiClients {
  return {
    transcriber: fakeTranscriber({ 'file:///a.m4a': 'sexta preciso levar o carro na revisão' }),
    embedder: fakeEmbedder(),
    llm: fakeLLM({ structured: () => extraction }),
    ...over,
  };
}

const jobs = () => db.all<{ step: string; attempts: number; next_run_at: string }>('SELECT step, attempts, next_run_at FROM jobs');

beforeEach(async () => {
  db = await createTestDb();
  clock = new Date('2026-11-24T13:00:00Z');
});

test('caminho feliz de voz: transcreve, extrai, embeda e fica ready', async () => {
  const ai = clients();
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'voice', audioPath: 'file:///a.m4a' });
  await p.submitNote(n.id);
  expect(await p.runOnce()).toEqual({ processed: 3, attempted: 3, paused: null });
  const d = (await getNote(db, n.id))!;
  expect(d.status).toBe('ready');
  expect(d.text).toBe('sexta preciso levar o carro na revisão');
  expect(d.title).toBe('Revisão do carro');
  expect(d.kind).toBe('task');
  expect(d.dates.map((x) => x.date)).toEqual(['2026-11-27']);
  expect((await db.all('SELECT * FROM chunks WHERE note_id = ?', [n.id])).length).toBeGreaterThanOrEqual(1);
  expect(await jobs()).toEqual([]);
});

test('nota de texto não chama o transcriber', async () => {
  const transcribe = jest.fn();
  const ai = clients({ transcriber: { transcribe } });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'ligar pro contador amanhã' });
  await p.submitNote(n.id);
  await p.runOnce();
  expect(transcribe).not.toHaveBeenCalled();
  expect((await getNote(db, n.id))!.status).toBe('ready');
});

test('prompt de extração usa o created_at da nota', async () => {
  const llm = fakeLLM({ structured: () => extraction });
  const ai = clients({ llm });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'amanhã', now: new Date('2026-11-25T02:50:00Z') });
  await p.submitNote(n.id);
  await p.runOnce();
  expect(llm.structuredCalls[0].system).toContain('terça, 2026-11-24 23:50 (-03:00)');
});

test('sem chave: pausa no_key e mantém os jobs', async () => {
  const p = createProcessor({ db, ai: () => null, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);
  expect(await p.runOnce()).toEqual({ processed: 0, attempted: 0, paused: 'no_key' });
  expect(await jobs()).toEqual([expect.objectContaining({ step: 'extract', attempts: 0 })]);
});

test('sem jobs e sem chave: não pausa', async () => {
  const p = createProcessor({ db, ai: () => null, now });
  expect(await p.runOnce()).toEqual({ processed: 0, attempted: 0, paused: null });
});

test('401: pausa auth sem consumir tentativa', async () => {
  const llm: LLM = fakeLLM({
    structured: () => {
      throw new AiError('auth', '401');
    },
  });
  const ai = clients({ llm });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);
  expect(await p.runOnce()).toEqual({ processed: 0, attempted: 1, paused: 'auth' });
  expect((await jobs())[0].attempts).toBe(0);
  expect((await getNote(db, n.id))!.status).toBe('pending');
});

test('backoff exponencial e failed na quinta falha', async () => {
  let calls = 0;
  const llm = fakeLLM({
    structured: () => {
      calls++;
      throw new AiError('server', '500');
    },
  });
  const ai = clients({ llm });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);

  await p.runOnce();
  let j = (await jobs())[0];
  expect(j.attempts).toBe(1);
  expect(j.next_run_at).toBe(new Date(clock.getTime() + 30_000).toISOString());

  advance(29_000);
  await p.runOnce();
  expect(calls).toBe(1);

  const delays = [30_000, 60_000, 120_000, 240_000];
  for (const d of delays) {
    advance(d);
    await p.runOnce();
  }
  expect(calls).toBe(5);
  const note = (await getNote(db, n.id))!;
  expect(note.status).toBe('failed');
  expect(note.error).toContain('500');
  expect(await jobs()).toEqual([]);
});

test('erro de rede pausa network sem consumir tentativa (nota offline nunca vira failed)', async () => {
  const llm = fakeLLM({
    structured: () => {
      throw new AiError('network', 'offline');
    },
  });
  const ai = clients({ llm });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);
  for (let i = 0; i < 10; i++) {
    expect(await p.runOnce()).toMatchObject({ processed: 0, paused: 'network' });
    advance(60_000);
  }
  expect((await jobs())[0].attempts).toBe(0);
  expect((await getNote(db, n.id))!.status).toBe('pending');
});

test('runOnce informa quantos jobs tentou, inclusive os que falharam', async () => {
  const llm = fakeLLM({
    structured: () => {
      throw new AiError('server', '500');
    },
  });
  const ai = clients({ llm });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);
  expect(await p.runOnce()).toEqual({ processed: 0, attempted: 1, paused: null });
});

test('áudio sem fala: ready com título padrão, sem LLM nem embedder', async () => {
  const llm = fakeLLM({});
  const embedder = fakeEmbedder();
  const ai = clients({ transcriber: fakeTranscriber({ 'file:///a.m4a': '   ' }), llm, embedder });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'voice', audioPath: 'file:///a.m4a' });
  await p.submitNote(n.id);
  await p.runOnce();
  const d = (await getNote(db, n.id))!;
  expect(d).toMatchObject({ status: 'ready', title: 'Áudio sem fala', kind: 'other', text: '' });
  expect(llm.structuredCalls).toHaveLength(0);
  expect(embedder.calls).toHaveLength(0);
  expect(await jobs()).toEqual([]);
});

test('edição durante a extração descarta o resultado antigo', async () => {
  let p!: ReturnType<typeof createProcessor>;
  let first = true;
  const llm = fakeLLM({
    structured: async (a) => {
      if (first) {
        first = false;
        await updateNoteText(db, noteId, 'texto novo', now());
        await p.resubmitAfterEdit(noteId);
        return { ...extraction, title: 'Antigo', dates: [{ date: '2026-01-01', time: null, label: 'velho' }] };
      }
      expect(a.messages[0].content).toBe('texto novo');
      return { ...extraction, title: 'Novo', dates: [] };
    },
  });
  const ai = clients({ llm });
  p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'texto velho' });
  const noteId = n.id;
  await p.submitNote(noteId);
  await p.runOnce();
  await p.runOnce();
  const d = (await getNote(db, noteId))!;
  expect(d.title).toBe('Novo');
  expect(d.dates).toEqual([]);
  expect(d.status).toBe('ready');
});

test('resubmitAfterEdit refaz extract e embed', async () => {
  const ai = clients();
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'a' });
  await p.submitNote(n.id);
  await p.runOnce();
  await updateNoteText(db, n.id, 'b');
  await p.resubmitAfterEdit(n.id);
  expect((await getNote(db, n.id))!.status).toBe('pending');
  expect(await jobs()).toEqual([expect.objectContaining({ step: 'extract' })]);
  await p.runOnce();
  const chunk = await db.get<{ text: string }>('SELECT text FROM chunks WHERE note_id = ?', [n.id]);
  expect(chunk!.text).toContain('b');
});

test('retryNote de nota de voz sem texto volta para transcribe', async () => {
  const transcriber = fakeTranscriber(async () => {
    throw new AiError('server', '500');
  });
  const ai = clients({ transcriber });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'voice', audioPath: 'file:///a.m4a' });
  await p.submitNote(n.id);
  for (let i = 0; i < 5; i++) {
    await p.runOnce();
    advance(10 * 60_000);
  }
  expect((await getNote(db, n.id))!.status).toBe('failed');
  await p.retryNote(n.id);
  expect((await getNote(db, n.id))!).toMatchObject({ status: 'pending', error: null });
  expect(await jobs()).toEqual([expect.objectContaining({ step: 'transcribe', attempts: 0 })]);
});

test('retryNote com texto volta para extract', async () => {
  const p = createProcessor({ db, ai: () => null, now });
  const n = await createNote(db, { source: 'voice', audioPath: 'file:///a.m4a', text: 'já transcrito' });
  await p.retryNote(n.id);
  expect(await jobs()).toEqual([expect.objectContaining({ step: 'extract' })]);
});

test('runOnce concorrente não processa em dobro', async () => {
  const ai = clients();
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);
  const [a, b] = await Promise.all([p.runOnce(), p.runOnce()]);
  expect(a.processed + b.processed).toBe(2);
});

test('pendingCount conta notas com jobs', async () => {
  const p = createProcessor({ db, ai: () => null, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);
  expect(await p.pendingCount()).toBe(1);
});

test('suspend espera a rodada atual terminar e impede novas até resume', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const llm = fakeLLM({
    structured: async () => {
      await gate;
      return extraction;
    },
  });
  const ai = clients({ llm });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);
  const running = p.runOnce();
  await new Promise((r) => setTimeout(r, 0));
  let suspended = false;
  const s = p.suspend().then(() => (suspended = true));
  await new Promise((r) => setTimeout(r, 0));
  expect(suspended).toBe(false);
  release();
  await running;
  await s;
  expect(suspended).toBe(true);
  const n2 = await createNote(db, { source: 'text', text: 'y' });
  await p.submitNote(n2.id);
  expect(await p.runOnce()).toEqual({ processed: 0, attempted: 0, paused: null });
  p.resume();
  expect((await p.runOnce()).processed).toBeGreaterThan(0);
});

test('runOnce concorrente devolve o último motivo de pausa (o aviso não some)', async () => {
  let release!: () => void;
  let calls = 0;
  const llm = fakeLLM({
    structured: async () => {
      calls++;
      if (calls === 1) throw new AiError('network', 'offline');
      await new Promise<void>((r) => (release = r));
      return extraction;
    },
  });
  const ai = clients({ llm });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);
  expect((await p.runOnce()).paused).toBe('network');
  const running = p.runOnce();
  await new Promise((r) => setTimeout(r, 0));
  expect((await p.runOnce()).paused).toBe('network');
  release();
  expect((await running).paused).toBe(null);
});

test('timeout conta como tentativa (com backoff) e não pausa a fila como "sem conexão"', async () => {
  const llm = fakeLLM({
    structured: () => {
      throw new AiError('timeout', 'sem resposta em 60 s');
    },
  });
  const ai = clients({ llm });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'text', text: 'x' });
  await p.submitNote(n.id);
  expect(await p.runOnce()).toEqual({ processed: 0, attempted: 1, paused: null });
  expect((await jobs())[0].attempts).toBe(1);
  for (const d of [30_000, 60_000, 120_000, 240_000]) {
    advance(d);
    await p.runOnce();
  }
  expect((await getNote(db, n.id))!.status).toBe('failed');
});

test('transcrição recebe a duração do áudio', async () => {
  const seen: unknown[] = [];
  const transcriber = {
    async transcribe(_uri: string, opts?: { durationMs?: number }) {
      seen.push(opts?.durationMs);
      return 'oi';
    },
  };
  const ai = clients({ transcriber });
  const p = createProcessor({ db, ai: () => ai, now });
  const n = await createNote(db, { source: 'voice', audioPath: 'file:///a.m4a', audioDurationMs: 42_000 });
  await p.submitNote(n.id);
  await p.runOnce();
  expect(seen).toEqual([42_000]);
});
