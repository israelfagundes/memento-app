import { AiError } from '../ports';
import { openaiFetch, parseSse } from './http';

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
