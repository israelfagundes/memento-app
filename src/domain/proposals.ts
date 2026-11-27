// Propostas de alteração vindas do chat: nunca aplicadas sem confirmação (spec §4.3).
import type { SqlDb } from '@/db/types';
import { newId } from '@/lib/id';
import { isValidHm, isValidYmd, nowIso } from '@/lib/time';

import { createNote, getNote, setActionDone, updateDate, updateNoteText } from './notes';
import type { Processor } from './queue';

export type ProposalTool = 'criar_nota' | 'marcar_acao' | 'editar_nota' | 'editar_data';

export interface Proposal {
  id: string;
  messageId: string | null;
  conversationId: string;
  tool: ProposalTool;
  args: Record<string, unknown>;
  summary: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'failed';
  createdAt: string;
  resolvedAt: string | null;
}

type Row = {
  id: string;
  message_id: string | null;
  conversation_id: string;
  tool: ProposalTool;
  args: string;
  summary: string;
  status: Proposal['status'];
  created_at: string;
  resolved_at: string | null;
};

const toProposal = (r: Row): Proposal => ({
  id: r.id,
  messageId: r.message_id,
  conversationId: r.conversation_id,
  tool: r.tool,
  args: JSON.parse(r.args),
  summary: r.summary,
  status: r.status,
  createdAt: r.created_at,
  resolvedAt: r.resolved_at,
});

const clip = (s: string, n = 80) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

async function validate(
  db: SqlDb,
  tool: ProposalTool,
  args: Record<string, unknown>,
): Promise<{ summary: string; args: Record<string, unknown> } | { error: string }> {
  switch (tool) {
    case 'criar_nota': {
      const texto = str(args.texto);
      if (!texto) return { error: 'texto vazio' };
      return { summary: `Criar nota: "${clip(texto)}"`, args: { texto } };
    }
    case 'marcar_acao': {
      const id = str(args.acao_id);
      const row = await db.get<{ text: string }>('SELECT text FROM note_actions WHERE id = ?', [id]);
      if (!row) return { error: 'ação não encontrada (use o acao_id devolvido pela busca)' };
      const feita = args.feita !== false;
      return { summary: `Marcar '${clip(row.text)}' como ${feita ? 'feita' : 'pendente'}`, args: { acao_id: id, feita } };
    }
    case 'editar_nota': {
      const id = str(args.id);
      const novo = str(args.novo_texto);
      const note = await getNote(db, id);
      if (!note) return { error: 'nota não encontrada' };
      if (!novo) return { error: 'novo_texto vazio' };
      return { summary: `Editar a nota "${clip(note.title ?? note.text, 40)}": "${clip(novo)}"`, args: { id, novo_texto: novo } };
    }
    case 'editar_data': {
      const id = str(args.data_id);
      const row = await db.get<{ label: string; date: string; time: string | null }>(
        'SELECT label, date, time FROM note_dates WHERE id = ?',
        [id],
      );
      if (!row) return { error: 'data não encontrada (use o data_id devolvido pela busca)' };
      if (!isValidYmd(args.data)) return { error: 'data inválida (use YYYY-MM-DD)' };
      // hora ausente: mantém o horário atual; hora null: remove o horário explicitamente.
      const cleared = args.hora === null;
      const hora = args.hora === undefined || args.hora === '' ? row.time : cleared ? null : args.hora;
      if (hora !== null && !isValidHm(hora)) return { error: 'hora inválida (use HH:mm)' };
      const [, m, d] = (args.data as string).split('-');
      const when = hora ? ` às ${hora}` : cleared && row.time ? ' (sem horário)' : '';
      return {
        summary: `Mudar a data "${row.label || row.date}" para ${d}/${m}${when}`,
        args: { data_id: id, data: args.data, hora },
      };
    }
  }
}

export async function createProposal(
  db: SqlDb,
  a: { conversationId: string; tool: ProposalTool; args: Record<string, unknown> },
): Promise<Proposal | { error: string }> {
  const v = await validate(db, a.tool, a.args);
  if ('error' in v) return v;
  const row: Row = {
    id: newId(),
    message_id: null,
    conversation_id: a.conversationId,
    tool: a.tool,
    args: JSON.stringify(v.args),
    summary: v.summary,
    status: 'pending',
    created_at: nowIso(),
    resolved_at: null,
  };
  await db.run('INSERT INTO proposals(id,message_id,conversation_id,tool,args,summary,status,created_at) VALUES(?,?,?,?,?,?,?,?)', [
    row.id,
    null,
    row.conversation_id,
    row.tool,
    row.args,
    row.summary,
    row.status,
    row.created_at,
  ]);
  return toProposal(row);
}

export async function attachProposals(db: SqlDb, proposalIds: string[], messageId: string): Promise<void> {
  for (const id of proposalIds) await db.run('UPDATE proposals SET message_id = ? WHERE id = ?', [messageId, id]);
}

async function load(db: SqlDb, id: string): Promise<Proposal> {
  const r = await db.get<Row>('SELECT * FROM proposals WHERE id = ?', [id]);
  if (!r) throw new Error('proposta não encontrada');
  return toProposal(r);
}

async function apply(d: { db: SqlDb; processor: Pick<Processor, 'submitNote' | 'resubmitAfterEdit'> }, p: Proposal): Promise<boolean> {
  const { db } = d;
  switch (p.tool) {
    case 'criar_nota': {
      const n = await createNote(db, { source: 'text', text: p.args.texto as string });
      await d.processor.submitNote(n.id);
      return true;
    }
    case 'marcar_acao': {
      const exists = await db.get('SELECT 1 AS x FROM note_actions WHERE id = ?', [p.args.acao_id as string]);
      if (!exists) return false;
      await setActionDone(db, p.args.acao_id as string, p.args.feita as boolean);
      return true;
    }
    case 'editar_nota': {
      const id = p.args.id as string;
      if (!(await getNote(db, id))) return false;
      await updateNoteText(db, id, p.args.novo_texto as string);
      await d.processor.resubmitAfterEdit(id);
      return true;
    }
    case 'editar_data': {
      const exists = await db.get('SELECT 1 AS x FROM note_dates WHERE id = ?', [p.args.data_id as string]);
      if (!exists) return false;
      await updateDate(db, p.args.data_id as string, { date: p.args.data as string, time: (p.args.hora as string | null) ?? null });
      return true;
    }
  }
}

/** Idempotente: só a primeira chamada sobre uma proposta pending aplica a alteração. */
export async function confirmProposal(
  d: { db: SqlDb; processor: Pick<Processor, 'submitNote' | 'resubmitAfterEdit'> },
  id: string,
): Promise<Proposal> {
  const { changes } = await d.db.run("UPDATE proposals SET status = 'confirmed', resolved_at = ? WHERE id = ? AND status = 'pending'", [
    nowIso(),
    id,
  ]);
  if (changes === 0) return load(d.db, id);
  const p = await load(d.db, id);
  let ok = false;
  try {
    ok = await apply(d, p);
  } catch {
    ok = false;
  }
  if (!ok) await d.db.run("UPDATE proposals SET status = 'failed' WHERE id = ?", [id]);
  return load(d.db, id);
}

export async function cancelProposal(db: SqlDb, id: string): Promise<Proposal> {
  await db.run("UPDATE proposals SET status = 'cancelled', resolved_at = ? WHERE id = ? AND status = 'pending'", [nowIso(), id]);
  return load(db, id);
}

export async function listProposals(db: SqlDb, messageId: string): Promise<Proposal[]> {
  const rows = await db.all<Row>('SELECT * FROM proposals WHERE message_id = ? ORDER BY created_at, rowid', [messageId]);
  return rows.map(toProposal);
}
