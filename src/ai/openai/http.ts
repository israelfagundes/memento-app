import { AiError } from '../ports';

export const OPENAI_BASE = 'https://api.openai.com';

/** fetch para a OpenAI com Authorization e mapeamento de erros em AiError. */
export async function openaiFetch(
  fetchImpl: typeof fetch,
  apiKey: string,
  path: string,
  init: RequestInit,
): Promise<Response> {
  let res: Response;
  try {
    res = await fetchImpl(`${OPENAI_BASE}${path}`, {
      ...init,
      headers: { ...((init.headers as Record<string, string>) ?? {}), Authorization: `Bearer ${apiKey}` },
    });
  } catch (e) {
    throw new AiError('network', e instanceof Error ? e.message : String(e));
  }
  if (res.ok) return res;
  let detail = '';
  try {
    detail = (await res.text()).slice(0, 300);
  } catch {
    // ignora
  }
  const s = res.status;
  const kind = s === 401 || s === 403 ? 'auth' : s === 429 ? 'rate_limit' : s >= 500 ? 'server' : 'bad_response';
  throw new AiError(kind, `OpenAI ${s}: ${detail}`);
}

/** Extrai os payloads `data:` completos de um buffer SSE; o resto incompleto volta em `rest`. */
export function parseSse(buffer: string): { events: string[]; rest: string } {
  const norm = buffer.replace(/\r\n/g, '\n');
  const parts = norm.split('\n\n');
  const rest = parts.pop() ?? '';
  const events: string[] = [];
  for (const block of parts) {
    const data = block
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    if (data && data !== '[DONE]') events.push(data);
  }
  return { events, rest };
}

/** Itera os payloads SSE de uma resposta em streaming. */
export async function* readSse(res: Response): AsyncIterable<string> {
  const body = res.body as ReadableStream<Uint8Array> | null;
  if (!body) {
    const { events } = parseSse((await res.text()) + '\n\n');
    yield* events;
    return;
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const { events, rest } = parseSse(buf);
    buf = rest;
    yield* events;
  }
  const { events } = parseSse(buf + '\n\n');
  yield* events;
}
