// Fakes determinísticos para testes.
import type { ChatMsg, Embedder, LLM, LlmChunk, LlmMessage, ToolDef, Transcriber } from './ports';

export function fakeTranscriber(map: Record<string, string> | ((uri: string) => Promise<string>)): Transcriber {
  return {
    async transcribe(uri: string, _opts?: { durationMs?: number }) {
      if (typeof map === 'function') return map(uri);
      if (!(uri in map)) throw new Error(`fakeTranscriber: uri desconhecida ${uri}`);
      return map[uri];
    },
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Bag-of-words com hash, normalizado: textos com palavras em comum têm cosseno > 0. */
export function fakeEmbedder(dim = 64): Embedder & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    async embed(texts) {
      calls.push(texts);
      return texts.map((t) => {
        const v = new Float32Array(dim);
        for (const w of t
          .toLowerCase()
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .split(/[^a-z0-9]+/)
          .filter(Boolean)) {
          v[hash(w) % dim] += 1;
        }
        const n = Math.hypot(...v);
        if (n > 0) for (let i = 0; i < dim; i++) v[i] /= n;
        return v;
      });
    },
  };
}

type StructuredArgs = { system: string; messages: ChatMsg[]; schemaName: string; schema: object };
type ChatArgs = { system: string; messages: LlmMessage[]; tools?: ToolDef[] };

export function fakeLLM(handlers: {
  structured?: (a: StructuredArgs) => unknown | Promise<unknown>;
  chat?: (a: ChatArgs, round: number) => LlmChunk[] | Promise<LlmChunk[]>;
}): LLM & { chatCalls: ChatArgs[]; structuredCalls: StructuredArgs[] } {
  const chatCalls: ChatArgs[] = [];
  const structuredCalls: StructuredArgs[] = [];
  return {
    chatCalls,
    structuredCalls,
    async structured<T>(a: StructuredArgs) {
      structuredCalls.push(a);
      if (!handlers.structured) throw new Error('fakeLLM: structured não configurado');
      return (await handlers.structured(a)) as T;
    },
    async *chat(a: ChatArgs) {
      const round = chatCalls.length;
      chatCalls.push({ ...a, messages: [...a.messages] });
      if (!handlers.chat) throw new Error('fakeLLM: chat não configurado');
      for (const c of await handlers.chat(a, round)) yield c;
    },
  };
}
