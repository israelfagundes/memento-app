import { AiError } from '../ports';

export const OPENAI_BASE = 'https://api.openai.com';

export const DEFAULT_TIMEOUT_MS = 60_000;
const NETWORK_ERROR_RE = /network|internet|connect|resolve host|unreachable|socket|timeout|timed out|abort|ssl|handshake|dns/i;

/**
 * fetch para a OpenAI com Authorization, timeout e mapeamento de erros em AiError.
 * Sem timeout, uma requisição pendurada (rede caiu no meio) travaria a fila para sempre.
 */
export async function openaiFetch(
  fetchImpl: typeof fetch,
  apiKey: string,
  path: string,
  init: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Rejeita antes de abortar: senão o fetch abortado ganha a corrida com um erro genérico.
      reject(new AiError('timeout', `sem resposta em ${Math.round(timeoutMs / 1000)} s`));
      controller.abort();
    }, timeoutMs);
  });
  let res: Response;
  try {
    res = await Promise.race([
      fetchImpl(`${OPENAI_BASE}${path}`, {
        ...init,
        signal: controller.signal,
        headers: { ...((init.headers as Record<string, string>) ?? {}), Authorization: `Bearer ${apiKey}` },
      }),
      timeout,
    ]);
  } catch (e) {
    if (e instanceof AiError) throw e;
    // Só erro com cara de rede vira "sem conexão"; o resto (ex.: corpo inválido) é falha de verdade e conta tentativa.
    const message = e instanceof Error ? e.message : String(e);
    throw new AiError(NETWORK_ERROR_RE.test(message) ? 'network' : 'bad_response', message);
  } finally {
    clearTimeout(timer);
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

/** Itera os payloads SSE de uma resposta em streaming; falha se ficar `idleMs` sem receber nada. */
export async function* readSse(res: Response, idleMs: number = DEFAULT_TIMEOUT_MS): AsyncIterable<string> {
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    const idle = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AiError('timeout', 'a resposta parou de chegar')), idleMs);
    });
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await Promise.race([reader.read(), idle]);
    } catch (e) {
      reader.cancel().catch(() => undefined);
      throw e;
    } finally {
      clearTimeout(timer);
    }
    if (chunk.done) break;
    buf += decoder.decode(chunk.value, { stream: true });
    const { events, rest } = parseSse(buf);
    buf = rest;
    yield* events;
  }
  const { events } = parseSse(buf + '\n\n');
  yield* events;
}
