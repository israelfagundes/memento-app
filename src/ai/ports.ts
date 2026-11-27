// Portas de IA: o domínio só conhece estas interfaces; o provedor é trocável.

export type ChatMsg = { role: 'user' | 'assistant'; content: string };
export type ToolCall = { id: string; name: string; arguments: string };
export type LlmMessage =
  ChatMsg | { role: 'assistant'; content: string | null; toolCalls: ToolCall[] } | { role: 'tool'; toolCallId: string; content: string };
export type ToolDef = { name: string; description: string; parameters: object };
export type LlmChunk = { type: 'text'; text: string } | { type: 'tool_call'; call: ToolCall };

/** network = sem conexão (espera de graça); timeout = conectado mas sem resposta a tempo (conta como tentativa). */
export type AiErrorKind = 'auth' | 'rate_limit' | 'network' | 'timeout' | 'server' | 'bad_response';

export class AiError extends Error {
  constructor(
    public kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export interface Transcriber {
  /** durationMs ajusta o tempo limite ao tamanho do áudio. */
  transcribe(audioUri: string, opts?: { durationMs?: number }): Promise<string>;
}

export interface Embedder {
  embed(texts: string[]): Promise<Float32Array[]>;
}

export interface LLM {
  structured<T>(a: { system: string; messages: ChatMsg[]; schemaName: string; schema: object }): Promise<T>;
  chat(a: { system: string; messages: LlmMessage[]; tools?: ToolDef[] }): AsyncIterable<LlmChunk>;
}

export interface AiClients {
  transcriber: Transcriber;
  embedder: Embedder;
  llm: LLM;
}
