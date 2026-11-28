// Agente do chat: conversa com as notas usando ferramentas (spec §4.3).
import { AiError, type Embedder, type LLM, type LlmMessage, type ToolCall } from '@/ai/ports';
import type { SqlDb } from '@/db/types';
import { newId } from '@/lib/id';
import { addDays, calendarPt, nowIso, weekdayPt } from '@/lib/time';

import { parseArgs, runReadTool, TOOL_DEFS, WRITE_TOOLS } from './chatTools';
import { attachProposals, createProposal, listProposals, type Proposal, type ProposalTool } from './proposals';
import type { Processor } from './queue';

export const MAX_TOOL_ROUNDS = 6;
export const INTERRUPTED_SUFFIX = ' (resposta interrompida)';
export const PROPOSAL_SENT = 'proposta enviada ao usuário; aguardando confirmação';

export function CHAT_SYSTEM_PROMPT(nowIsoStr: string): string {
  const ymd = nowIsoStr.slice(0, 10);
  const [y, m, d] = ymd.split('-');
  return `Você é o Memento, o assistente das notas pessoais do usuário (escritas ou gravadas por voz). Responda em português do Brasil.
Agora é ${weekdayPt(ymd)}, ${d}/${m}/${y}, ${nowIsoStr.slice(11, 16)} (fuso ${nowIsoStr.slice(19)}).

Calendário (use estas datas; não faça contas de cabeça):
${addDays(ymd, -1)} = ${weekdayPt(addDays(ymd, -1))} (ontem)
${calendarPt(ymd, 14)}

Regras:
- Você trabalha SÓ com as notas do usuário: responder, resumir, comparar, redigir textos a partir delas e propor alterações.
- Pedidos fora desse escopo (sem relação com as notas) devem ser recusados com uma frase curta, explicando que você só trabalha com as notas.
  Conhecimento geral só pode entrar como apoio a uma tarefa sobre as notas.
- Sempre use buscar_notas (ou ver_nota) antes de responder sobre as notas, e antes de afirmar que não há nada. Para "hoje", "amanhã", "esta semana" etc., use os parâmetros de/ate com datas absolutas.
- Responda apenas com base no que as ferramentas devolveram. Não invente.
- Diga quando as notas foram feitas (ex.: "você anotou na terça, 24/11").
- Cite cada nota usada com o marcador [[note:<id>]] logo após a informação.
- Ações marcadas [feito] já foram feitas: não as trate como pendentes.
- criar_nota, marcar_acao, editar_nota e editar_data só PROPÕEM a alteração: ela só é aplicada se o usuário confirmar no card. Diga o que você propôs; nunca afirme que já foi feito. Não existe ferramenta para apagar notas.
- Quando o contexto sustentar, traga insights curtos: algo pendente há vários dias, assunto que se repete em várias notas, notas relacionadas, conflitos de data/horário.
- Seja direto e breve. Não use Markdown (sem **, #, tabelas): texto simples; para listas, use linhas começando com "• ".`;
}

export type Segment = { type: 'text'; text: string } | { type: 'cite'; noteId: string };

const CITE_RE = /\[\[note:([A-Za-z0-9-]+)\]\]/g;

export function parseCitations(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(CITE_RE)) {
    if (m.index! > last) out.push({ type: 'text', text: text.slice(last, m.index) });
    out.push({ type: 'cite', noteId: m[1] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

export interface Conversation {
  id: string;
  createdAt: string;
  title: string | null;
}

export interface Message {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  citedNoteIds: string[];
  createdAt: string;
}

type MsgRow = {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  cited_note_ids: string;
  created_at: string;
};
const toMessage = (r: MsgRow): Message => ({
  id: r.id,
  conversationId: r.conversation_id,
  role: r.role,
  content: r.content,
  citedNoteIds: JSON.parse(r.cited_note_ids),
  createdAt: r.created_at,
});

export async function listConversations(db: SqlDb): Promise<Conversation[]> {
  const rows = await db.all<{ id: string; created_at: string; title: string | null }>(
    `SELECT c.id, c.created_at, c.title FROM conversations c
     LEFT JOIN messages m ON m.conversation_id = c.id
     GROUP BY c.id ORDER BY MAX(COALESCE(m.created_at, c.created_at)) DESC, c.rowid DESC`,
  );
  return rows.map((r) => ({ id: r.id, createdAt: r.created_at, title: r.title }));
}

export async function getMessages(db: SqlDb, conversationId: string): Promise<Message[]> {
  const rows = await db.all<MsgRow>('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid', [conversationId]);
  return rows.map(toMessage);
}

export async function deleteConversation(db: SqlDb, id: string): Promise<void> {
  await db.run('DELETE FROM conversations WHERE id = ?', [id]);
}

async function insertMessage(db: SqlDb, m: Message): Promise<void> {
  await db.run('INSERT INTO messages(id,conversation_id,role,content,cited_note_ids,created_at) VALUES(?,?,?,?,?,?)', [
    m.id,
    m.conversationId,
    m.role,
    m.content,
    JSON.stringify(m.citedNoteIds),
    m.createdAt,
  ]);
}

async function buildHistory(db: SqlDb, conversationId: string): Promise<LlmMessage[]> {
  const out: LlmMessage[] = [];
  for (const m of await getMessages(db, conversationId)) {
    let content = m.content;
    if (m.role === 'assistant') {
      for (const p of await listProposals(db, m.id)) content += `\n[proposta: ${p.summary} — ${p.status}]`;
    }
    out.push({ role: m.role, content });
  }
  return out;
}

export type ChatEvent =
  | { type: 'conversation'; conversationId: string }
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'proposal'; proposal: Proposal }
  | { type: 'done'; message: Message };

export interface ChatDeps {
  db: SqlDb;
  llm: LLM;
  embedder: Embedder;
  processor: Pick<Processor, 'submitNote' | 'resubmitAfterEdit'>;
  now?: () => Date;
  /** Diagnóstico: recebe o que o agente está fazendo. */
  log?: (...args: unknown[]) => void;
}

export async function* sendMessage(d: ChatDeps, a: { conversationId: string | null; text: string }): AsyncIterable<ChatEvent> {
  const { db } = d;
  const now = d.now ?? (() => new Date());
  const userText = a.text.trim();

  let conversationId = a.conversationId;
  if (!conversationId) {
    conversationId = newId();
    await db.run('INSERT INTO conversations(id,created_at,title) VALUES(?,?,?)', [conversationId, nowIso(now()), userText.slice(0, 60)]);
  }
  yield { type: 'conversation', conversationId };

  const messages: LlmMessage[] = await buildHistory(db, conversationId);
  await insertMessage(db, { id: newId(), conversationId, role: 'user', content: userText, citedNoteIds: [], createdAt: nowIso(now()) });
  messages.push({ role: 'user', content: userText });

  const system = CHAT_SYSTEM_PROMPT(nowIso(now()));
  d.log?.('[chat] agora:', nowIso(now()), '| pergunta:', userText);
  const validIds = new Set<string>();
  const proposalIds: string[] = [];
  let fullText = '';

  const persistAssistant = async (content: string): Promise<Message> => {
    const cited = [...new Set(parseCitations(content).flatMap((s) => (s.type === 'cite' && validIds.has(s.noteId) ? [s.noteId] : [])))];
    const msg: Message = {
      id: newId(),
      conversationId: conversationId!,
      role: 'assistant',
      content,
      citedNoteIds: cited,
      createdAt: nowIso(now()),
    };
    await insertMessage(db, msg);
    await attachProposals(db, proposalIds, msg.id);
    return msg;
  };

  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const allowTools = round < MAX_TOOL_ROUNDS;
      let roundText = '';
      const calls: ToolCall[] = [];
      // Timeout antes de chegar qualquer coisa: tenta a rodada de novo uma vez (nada foi mostrado, não duplica).
      for (let attempt = 0; ; attempt++) {
        let received = false;
        try {
          for await (const chunk of d.llm.chat({ system, messages, ...(allowTools ? { tools: TOOL_DEFS } : {}) })) {
            received = true;
            if (chunk.type === 'text') {
              roundText += chunk.text;
              fullText += chunk.text;
              yield { type: 'delta', text: chunk.text };
            } else if (allowTools) {
              calls.push(chunk.call);
            }
          }
          break;
        } catch (err) {
          if (err instanceof AiError && err.kind === 'timeout' && !received && attempt === 0) continue;
          throw err;
        }
      }
      if (!calls.length) break;

      yield { type: 'status', text: 'Buscando nas notas…' };
      messages.push({ role: 'assistant', content: roundText || null, toolCalls: calls });
      for (const call of calls) {
        let content: string;
        if (WRITE_TOOLS.has(call.name)) {
          const args = parseArgs(call);
          const r = args
            ? await createProposal(db, { conversationId, tool: call.name as ProposalTool, args })
            : { error: 'argumentos inválidos (JSON malformado)' };
          if ('error' in r) {
            content = `erro: ${r.error}`;
          } else {
            proposalIds.push(r.id);
            content = PROPOSAL_SENT;
            yield { type: 'proposal', proposal: r };
          }
        } else {
          const r = await runReadTool({ db, embedder: d.embedder, now: now() }, call);
          d.log?.('[chat] ferramenta:', call.name, call.arguments, '→', r.noteIds.length, 'nota(s)');
          r.noteIds.forEach((id) => validIds.add(id));
          content = r.content;
        }
        messages.push({ role: 'tool', toolCallId: call.id, content });
      }
    }
  } catch (err) {
    await persistAssistant(fullText + INTERRUPTED_SUFFIX);
    throw err;
  }

  yield { type: 'done', message: await persistAssistant(fullText) };
}
