import { AiError } from '../ports';
import { openaiFetch, parseSse, readSse } from './http';

test('parseSse separa eventos e ignora [DONE]', () => {
  expect(parseSse('data: {"a":1}\n\ndata: {"a":2}\n\ndata: [DONE]\n\n')).toEqual({ events: ['{"a":1}', '{"a":2}'], rest: '' });
});

test('parseSse guarda evento incompleto em rest', () => {
  expect(parseSse('data: {"a":1}\n\ndata: {"a"')).toEqual({ events: ['{"a":1}'], rest: 'data: {"a"' });
});

test('parseSse aceita \\r\\n', () => {
  expect(parseSse('data: {"a":1}\r\n\r\n').events).toEqual(['{"a":1}']);
});

const respond = (status: number) => (async () => new Response('{}', { status })) as unknown as typeof fetch;

test.each([
  [401, 'auth'],
  [403, 'auth'],
  [429, 'rate_limit'],
  [500, 'server'],
  [503, 'server'],
  [400, 'bad_response'],
])('status %i vira AiError(%s)', async (status, kind) => {
  await expect(openaiFetch(respond(status), 'k', '/v1/x', { method: 'POST' })).rejects.toMatchObject({ kind });
});

test('fetch que rejeita vira AiError(network)', async () => {
  const f = (async () => {
    throw new TypeError('Network request failed');
  }) as unknown as typeof fetch;
  const err = await openaiFetch(f, 'k', '/v1/x', {}).catch((e) => e);
  expect(err).toBeInstanceOf(AiError);
  expect(err.kind).toBe('network');
});

test('envia Authorization Bearer e a URL base', async () => {
  const f = jest.fn(async () => new Response('{}', { status: 200 }));
  await openaiFetch(f as unknown as typeof fetch, 'sk-1', '/v1/models', {});
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('https://api.openai.com/v1/models');
  expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-1');
});

describe('timeouts', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('requisição pendurada vira AiError(timeout) depois do timeout', async () => {
    const hanging = ((_u: string, init: RequestInit) =>
      new Promise((_r, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch;
    const p = openaiFetch(hanging, 'k', '/v1/x', {}, 5_000).catch((e) => e);
    await jest.advanceTimersByTimeAsync(5_001);
    const err = await p;
    expect(err).toBeInstanceOf(AiError);
    expect(err.kind).toBe('timeout');
  });

  test('stream parado no meio vira AiError(timeout) depois do timeout de inatividade', async () => {
    const enc = new TextEncoder();
    let first = true;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (first) {
          first = false;
          controller.enqueue(enc.encode('data: {"a":1}\n\n'));
        }
        return new Promise(() => {}); // nunca mais envia nada
      },
    });
    const events: string[] = [];
    const p = (async () => {
      for await (const e of readSse({ body } as unknown as Response, 3_000)) events.push(e);
    })().catch((e) => e);
    await jest.advanceTimersByTimeAsync(3_001);
    const err = await p;
    expect(events).toEqual(['{"a":1}']);
    expect(err).toBeInstanceOf(AiError);
    expect(err.kind).toBe('timeout');
  });
});

test('exceção do fetch que não é de rede (ex.: corpo inválido) não vira "sem conexão"', async () => {
  const f = (async () => {
    throw new Error('Unsupported FormDataPart implementation');
  }) as unknown as typeof fetch;
  const err = await openaiFetch(f, 'k', '/v1/x', {}).catch((e) => e);
  expect(err.kind).toBe('bad_response');
  expect(err.message).toContain('Unsupported FormDataPart');
});

test.each([
  'Network request failed',
  'Unable to resolve host "api.openai.com"',
  'Failed to connect to api.openai.com',
  'Software caused connection abort',
  'timeout',
])('exceção de rede "%s" vira network', async (msg) => {
  const f = (async () => {
    throw new Error(msg);
  }) as unknown as typeof fetch;
  expect((await openaiFetch(f, 'k', '/v1/x', {}).catch((e) => e)).kind).toBe('network');
});
