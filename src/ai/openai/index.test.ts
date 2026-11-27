import type { LlmChunk } from '../ports';
import { createOpenAI, DEFAULT_CHAT_MODEL } from './index';

type Call = { url: string; init: RequestInit };

function mockFetch(responses: (() => Response)[]) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return responses.shift()!();
  }) as unknown as typeof fetch;
  return { f, calls };
}

const json = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 });
const sse = (payloads: unknown[]) => () =>
  new Response(payloads.map((p) => `data: ${JSON.stringify(p)}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200 });

async function collect(it: AsyncIterable<LlmChunk>) {
  const out: LlmChunk[] = [];
  for await (const c of it) out.push(c);
  return out;
}

test('modelo padrão do chat', () => {
  expect(DEFAULT_CHAT_MODEL).toBe('gpt-6-luna');
});

test('transcribe envia gpt-transcribe com languages=[pt] e devolve texto aparado', async () => {
  const { f, calls } = mockFetch([json({ text: '  olá mundo \n' })]);
  const ai = createOpenAI({
    apiKey: 'k',
    chatModel: 'gpt-6-luna',
    fetchImpl: (() => {
      throw new Error('não deve usar o fetch de streaming');
    }) as unknown as typeof fetch,
    uploadFetchImpl: f,
  });
  expect(await ai.transcriber.transcribe('file:///a.m4a')).toBe('olá mundo');
  expect(calls[0].url).toBe('https://api.openai.com/v1/audio/transcriptions');
  const body = calls[0].init.body as FormData;
  expect(body.get('model')).toBe('gpt-transcribe');
  expect(body.getAll('languages[]')).toEqual(['pt']);
  expect(body.get('language')).toBeNull();
});

test('embed usa text-embedding-3-small e respeita data[i].index', async () => {
  const { f, calls } = mockFetch([
    json({
      data: [
        { index: 1, embedding: [0, 1] },
        { index: 0, embedding: [1, 0] },
      ],
    }),
  ]);
  const ai = createOpenAI({ apiKey: 'k', chatModel: 'm', fetchImpl: f });
  const out = await ai.embedder.embed(['a', 'b']);
  expect(JSON.parse(calls[0].init.body as string)).toEqual({ model: 'text-embedding-3-small', input: ['a', 'b'] });
  expect(out.map((v) => Array.from(v))).toEqual([
    [1, 0],
    [0, 1],
  ]);
  expect(out[0]).toBeInstanceOf(Float32Array);
});

test('embed de lista vazia não chama a API', async () => {
  const { f, calls } = mockFetch([]);
  const ai = createOpenAI({ apiKey: 'k', chatModel: 'm', fetchImpl: f });
  expect(await ai.embedder.embed([])).toEqual([]);
  expect(calls).toHaveLength(0);
});

test('structured envia json_schema strict e faz parse', async () => {
  const { f, calls } = mockFetch([json({ choices: [{ message: { content: '{"x":1}' } }] })]);
  const ai = createOpenAI({ apiKey: 'k', chatModel: 'gpt-6-luna', fetchImpl: f });
  const r = await ai.llm.structured<{ x: number }>({
    system: 'S',
    messages: [{ role: 'user', content: 'u' }],
    schemaName: 'n',
    schema: { type: 'object' },
  });
  expect(r).toEqual({ x: 1 });
  const body = JSON.parse(calls[0].init.body as string);
  expect(body.model).toBe('gpt-6-luna');
  expect(body.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'n', strict: true, schema: { type: 'object' } } });
  expect(body.messages).toEqual([
    { role: 'system', content: 'S' },
    { role: 'user', content: 'u' },
  ]);
});

test('structured com conteúdo não-JSON vira bad_response', async () => {
  const { f } = mockFetch([json({ choices: [{ message: { content: 'oops' } }] })]);
  const ai = createOpenAI({ apiKey: 'k', chatModel: 'm', fetchImpl: f });
  await expect(ai.llm.structured({ system: 'S', messages: [], schemaName: 'n', schema: {} })).rejects.toMatchObject({
    kind: 'bad_response',
  });
});

test('chat sem tools produz deltas de texto em ordem', async () => {
  const { f, calls } = mockFetch([
    sse([
      { choices: [{ delta: { content: 'Olá' } }] },
      { choices: [{ delta: { content: ', mundo' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
    ]),
  ]);
  const ai = createOpenAI({ apiKey: 'k', chatModel: 'gpt-6-luna', fetchImpl: f });
  expect(await collect(ai.llm.chat({ system: 'S', messages: [{ role: 'user', content: 'oi' }] }))).toEqual([
    { type: 'text', text: 'Olá' },
    { type: 'text', text: ', mundo' },
  ]);
  const body = JSON.parse(calls[0].init.body as string);
  expect(body.stream).toBe(true);
  expect(body.reasoning_effort).toBe('none');
  expect(body.tools).toBeUndefined();
});

test('chat com tools acumula tool_calls fragmentadas e converte mensagens', async () => {
  const { f, calls } = mockFetch([
    sse([
      {
        choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'buscar_notas', arguments: '' } }] } }],
      },
      {
        choices: [
          { delta: { tool_calls: [{ index: 1, id: 'c2', type: 'function', function: { name: 'ver_nota', arguments: '{"id"' } }] } },
        ],
      },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"consulta":' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 1, function: { arguments: ':"n1"}' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"carro"}' } }] }, finish_reason: 'tool_calls' }] },
    ]),
  ]);
  const ai = createOpenAI({ apiKey: 'k', chatModel: 'gpt-6-luna', fetchImpl: f });
  const out = await collect(
    ai.llm.chat({
      system: 'S',
      messages: [
        { role: 'user', content: 'q' },
        { role: 'assistant', content: null, toolCalls: [{ id: 'c0', name: 'ver_nota', arguments: '{}' }] },
        { role: 'tool', toolCallId: 'c0', content: 'r' },
      ],
      tools: [{ name: 'buscar_notas', description: 'd', parameters: { type: 'object' } }],
    }),
  );
  expect(out).toEqual([
    { type: 'tool_call', call: { id: 'c1', name: 'buscar_notas', arguments: '{"consulta":"carro"}' } },
    { type: 'tool_call', call: { id: 'c2', name: 'ver_nota', arguments: '{"id":"n1"}' } },
  ]);
  const body = JSON.parse(calls[0].init.body as string);
  expect(body.tools).toEqual([{ type: 'function', function: { name: 'buscar_notas', description: 'd', parameters: { type: 'object' } } }]);
  expect(body.messages.slice(2)).toEqual([
    { role: 'assistant', content: null, tool_calls: [{ id: 'c0', type: 'function', function: { name: 'ver_nota', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c0', content: 'r' },
  ]);
});

test('reasoning_effort só vai para modelos que suportam', async () => {
  const { f, calls } = mockFetch([sse([{ choices: [{ delta: { content: 'a' } }] }])]);
  const ai = createOpenAI({ apiKey: 'k', chatModel: 'gpt-4o-mini', fetchImpl: f });
  await collect(ai.llm.chat({ system: 'S', messages: [] }));
  expect(JSON.parse(calls[0].init.body as string).reasoning_effort).toBeUndefined();
});

test('transcribe usa o fetch global (multipart com {uri}), nunca o fetch de streaming', async () => {
  const streaming = jest.fn();
  const original = globalThis.fetch;
  const globalFetch = jest.fn(async () => new Response(JSON.stringify({ text: 'oi' }), { status: 200 }));
  globalThis.fetch = globalFetch as unknown as typeof fetch;
  try {
    const ai = createOpenAI({ apiKey: 'k', chatModel: 'm', fetchImpl: streaming as unknown as typeof fetch });
    expect(await ai.transcriber.transcribe('file:///a.m4a')).toBe('oi');
    expect(globalFetch).toHaveBeenCalledTimes(1);
    expect(streaming).not.toHaveBeenCalled();
  } finally {
    globalThis.fetch = original;
  }
});

describe('timeout da transcrição proporcional ao áudio', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const hanging = ((_u: string, init: RequestInit) =>
    new Promise((_r, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch;

  test('áudio de 5 min tem 60 s + 30 s/min = 210 s', async () => {
    const ai = createOpenAI({ apiKey: 'k', chatModel: 'm', fetchImpl: hanging, uploadFetchImpl: hanging });
    let settled = false;
    const p = ai.transcriber.transcribe('file:///a.m4a', { durationMs: 300_000 }).catch((e) => ((settled = true), e));
    await jest.advanceTimersByTimeAsync(200_000);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(10_001);
    expect((await p).kind).toBe('timeout');
  });

  test('sem duração conhecida usa 120 s', async () => {
    const ai = createOpenAI({ apiKey: 'k', chatModel: 'm', fetchImpl: hanging, uploadFetchImpl: hanging });
    const p = ai.transcriber.transcribe('file:///a.m4a').catch((e) => e);
    await jest.advanceTimersByTimeAsync(120_001);
    expect((await p).kind).toBe('timeout');
  });
});
