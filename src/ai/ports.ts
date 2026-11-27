// Portas de IA: o domínio só conhece estas interfaces; o provedor é trocável.

export type ChatMsg = { role: 'user' | 'assistant'; content: string };
export type ToolCall = { id: string; name: string; arguments: string };
export type LlmMessage =
  ChatMsg | { role: 'assistant'; content: string | null; toolCalls: ToolCall[] } | { role: 'tool'; toolCallId: string; content: string };
export type ToolDef = { name: string; description: string; parameters: object };
export type LlmChunk = { type: 'text'; text: string } | { type: 'tool_call'; call: ToolCall };

export type AiErrorKind = 'auth' | 'rate_limit' | 'network' | 'server' | 'bad_response';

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
  transcribe(audioUri: string): Promise<string>;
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
