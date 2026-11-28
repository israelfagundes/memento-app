import { AiError, type AiClients, type LlmChunk, type LlmMessage, type ToolCall } from '../ports';
import { openaiFetch, readSse } from './http';

export const TRANSCRIBE_MODEL = 'gpt-transcribe';
export const EMBED_MODEL = 'text-embedding-3-small';
export const DEFAULT_CHAT_MODEL = 'gpt-6-luna';

/** Tempo limite da transcrição: 60 s + 30 s por minuto de áudio (120 s se a duração for desconhecida). */
export function transcribeTimeoutMs(durationMs?: number | null): number {
  return durationMs ? 60_000 + Math.ceil((durationMs / 60_000) * 30_000) : 120_000;
}

/** Modelos de raciocínio exigem reasoning_effort 'none' para function calling no Chat Completions. */
function reasoningParams(model: string): Record<string, string> {
  return /^(gpt-5|gpt-6|o\d)/.test(model) ? { reasoning_effort: 'none' } : {};
}

function toApiMessages(system: string, messages: LlmMessage[]) {
  return [
    { role: 'system', content: system },
    ...messages.map((m) => {
      if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
      if ('toolCalls' in m)
        return {
          role: 'assistant',
          content: m.content,
          tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })),
        };
      return { role: m.role, content: m.content };
    }),
  ];
}

function defaultReadFile(uri: string): Promise<Uint8Array> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File } = require('expo-file-system') as typeof import('expo-file-system');
  return new File(uri).bytes();
}

/**
 * Parte de arquivo do multipart. No Expo SDK 58 o fetch (inclusive o global) só aceita string, Blob
 * ou objeto com bytes(); o formato {uri} do React Native falha com "Unsupported FormDataPart".
 */
export function audioPart(uri: string, readFile: (uri: string) => Promise<Uint8Array>) {
  return { name: 'audio.m4a', type: 'audio/mp4', bytes: () => readFile(uri) };
}

function defaultFetch(): typeof fetch {
  // expo/fetch suporta streaming (response.body) no React Native; carregado sob demanda para não pesar nos testes.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo/fetch').fetch as typeof fetch;
}

export function createOpenAI(cfg: {
  apiKey: string;
  chatModel: string;
  /** fetch para JSON e streaming (padrão: expo/fetch). */
  fetchImpl?: typeof fetch;
  /** Lê os bytes de um arquivo local (padrão: expo-file-system). */
  readFile?: (uri: string) => Promise<Uint8Array>;
}): AiClients {
  const f = cfg.fetchImpl ?? defaultFetch();
  const post = (path: string, body: unknown) =>
    openaiFetch(f, cfg.apiKey, path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  return {
    transcriber: {
      async transcribe(audioUri, opts) {
        const form = new FormData();
        form.append('file', audioPart(audioUri, cfg.readFile ?? defaultReadFile) as unknown as Blob);
        form.append('model', TRANSCRIBE_MODEL);
        form.append('languages[]', 'pt');
        const res = await openaiFetch(
          f,
          cfg.apiKey,
          '/v1/audio/transcriptions',
          { method: 'POST', body: form },
          transcribeTimeoutMs(opts?.durationMs),
        );
        const json = (await res.json()) as { text?: unknown };
        if (typeof json.text !== 'string') throw new AiError('bad_response', 'transcrição sem texto');
        return json.text.trim();
      },
    },

    embedder: {
      async embed(texts) {
        if (!texts.length) return [];
        const res = await post('/v1/embeddings', { model: EMBED_MODEL, input: texts });
        const json = (await res.json()) as { data?: { index: number; embedding: number[] }[] };
        if (!Array.isArray(json.data) || json.data.length !== texts.length) throw new AiError('bad_response', 'embeddings incompletos');
        return [...json.data].sort((a, b) => a.index - b.index).map((d) => Float32Array.from(d.embedding));
      },
    },

    llm: {
      async structured<T>(a: {
        system: string;
        messages: { role: 'user' | 'assistant'; content: string }[];
        schemaName: string;
        schema: object;
      }) {
        const res = await post('/v1/chat/completions', {
          model: cfg.chatModel,
          ...reasoningParams(cfg.chatModel),
          messages: toApiMessages(a.system, a.messages),
          response_format: { type: 'json_schema', json_schema: { name: a.schemaName, strict: true, schema: a.schema } },
        });
        const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const content = json.choices?.[0]?.message?.content;
        try {
          return JSON.parse(content ?? '') as T;
        } catch {
          throw new AiError('bad_response', 'resposta estruturada não é JSON');
        }
      },

      async *chat(a): AsyncIterable<LlmChunk> {
        const res = await post('/v1/chat/completions', {
          model: cfg.chatModel,
          ...reasoningParams(cfg.chatModel),
          stream: true,
          messages: toApiMessages(a.system, a.messages),
          ...(a.tools?.length
            ? {
                tools: a.tools.map((t) => ({
                  type: 'function',
                  function: { name: t.name, description: t.description, parameters: t.parameters },
                })),
              }
            : {}),
        });
        const pending = new Map<number, ToolCall>();
        for await (const payload of readSse(res)) {
          let evt: {
            choices?: {
              delta?: { content?: string; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] };
            }[];
          };
          try {
            evt = JSON.parse(payload);
          } catch {
            throw new AiError('bad_response', 'evento SSE inválido');
          }
          const delta = evt.choices?.[0]?.delta;
          if (!delta) continue;
          if (delta.content) yield { type: 'text', text: delta.content };
          for (const tc of delta.tool_calls ?? []) {
            const cur = pending.get(tc.index) ?? { id: '', name: '', arguments: '' };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.name += tc.function.name;
            if (tc.function?.arguments) cur.arguments += tc.function.arguments;
            pending.set(tc.index, cur);
          }
        }
        for (const [, call] of [...pending.entries()].sort((x, y) => x[0] - y[0])) yield { type: 'tool_call', call };
      },
    },
  };
}
