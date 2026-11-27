// Ferramentas do agente do chat (spec §4.3).
import type { Embedder, ToolCall, ToolDef } from '@/ai/ports';
import type { SqlDb } from '@/db/types';
import { daysBetween, formatNoteStamp, localDate, nowIso } from '@/lib/time';

import { getNote } from './notes';
import { searchNotes } from './retrieval';
import type { NoteDetail } from './types';

const ymd = { type: 'string', description: 'Data no formato YYYY-MM-DD' };

export const TOOL_DEFS: ToolDef[] = [
  {
    name: 'buscar_notas',
    description:
      'Busca nas notas do usuário. Use "de"/"ate" para perguntas sobre datas (ex.: hoje, amanhã, esta semana) e "consulta" para assunto. ' +
      'campo_data "mencionada" (padrão) busca datas citadas nas notas; "criada" busca pela data em que a nota foi feita (ex.: "o que anotei ontem"). ' +
      'Pode ser chamada várias vezes.',
    parameters: {
      type: 'object',
      properties: {
        consulta: { type: 'string', description: 'Assunto a buscar (busca semântica)' },
        de: ymd,
        ate: ymd,
        campo_data: { type: 'string', enum: ['mencionada', 'criada'] },
        incluir_feitas: { type: 'boolean', description: 'Incluir ações já feitas (padrão false)' },
        limite: { type: 'integer', minimum: 1, maximum: 12 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'ver_nota',
    description: 'Abre uma nota completa pelo id.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'criar_nota',
    description: 'PROPÕE criar uma nota de texto. Só é aplicada se o usuário confirmar.',
    parameters: { type: 'object', properties: { texto: { type: 'string' } }, required: ['texto'], additionalProperties: false },
  },
  {
    name: 'marcar_acao',
    description: 'PROPÕE marcar uma ação (pelo id da ação) como feita ou pendente. Só é aplicada se o usuário confirmar.',
    parameters: {
      type: 'object',
      properties: { acao_id: { type: 'string' }, feita: { type: 'boolean' } },
      required: ['acao_id', 'feita'],
      additionalProperties: false,
    },
  },
  {
    name: 'editar_nota',
    description: 'PROPÕE substituir o texto de uma nota. Só é aplicada se o usuário confirmar.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' }, novo_texto: { type: 'string' } },
      required: ['id', 'novo_texto'],
      additionalProperties: false,
    },
  },
  {
    name: 'editar_data',
    description: 'PROPÕE mudar uma data extraída de uma nota (pelo id da data). Só é aplicada se o usuário confirmar.',
    parameters: {
      type: 'object',
      properties: {
        data_id: { type: 'string' },
        data: ymd,
        hora: { type: ['string', 'null'], description: 'HH:mm. Omitir mantém o horário atual; null remove o horário.' },
      },
      required: ['data_id', 'data'],
      additionalProperties: false,
    },
  },
];

export const WRITE_TOOLS = new Set(['criar_nota', 'marcar_acao', 'editar_nota', 'editar_data']);

const MAX_TEXT = 1500;

function ago(createdAt: string, now: Date): string {
  const d = daysBetween(localDate(createdAt), localDate(nowIso(now)));
  if (d <= 0) return 'hoje';
  if (d === 1) return 'ontem';
  return `há ${d} dias`;
}

export function serializeNotesForLlm(notes: NoteDetail[], now: Date): string {
  if (!notes.length) return '(nenhuma nota encontrada)';
  return notes
    .map((n) => {
      const text = n.text.length > MAX_TEXT ? n.text.slice(0, MAX_TEXT) + '…' : n.text;
      const lines = [
        `<nota id="${n.id}">`,
        `criada em ${formatNoteStamp(n.createdAt)} (${ago(n.createdAt, now)})`,
        `título: ${n.title ?? '(sem título)'}`,
        `texto: ${text || '(vazio)'}`,
      ];
      if (n.dates.length)
        lines.push(
          'datas:',
          ...n.dates.map((d) => `- [data_id=${d.id}] ${d.date}${d.time ? ' ' + d.time : ''}${d.label ? ` ("${d.label}")` : ''}`),
        );
      if (n.actions.length)
        lines.push(
          'ações:',
          ...n.actions.map(
            (a) => `- [acao_id=${a.id}] [${a.done ? 'feito' : 'pendente'}] ${a.text}${a.dueDate ? ` (até ${a.dueDate})` : ''}`,
          ),
        );
      if (n.people.length) lines.push(`pessoas: ${n.people.join(', ')}`);
      lines.push('</nota>');
      return lines.join('\n');
    })
    .join('\n\n');
}

export function parseArgs(call: ToolCall): Record<string, unknown> | null {
  try {
    const v = JSON.parse(call.arguments || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

const optStr = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

export async function runReadTool(
  d: { db: SqlDb; embedder: Embedder; now: Date },
  call: ToolCall,
): Promise<{ content: string; noteIds: string[] }> {
  const args = parseArgs(call);
  if (!args) return { content: 'erro: argumentos inválidos (JSON malformado)', noteIds: [] };

  if (call.name === 'buscar_notas') {
    const notes = await searchNotes(d, {
      query: optStr(args.consulta),
      from: optStr(args.de),
      to: optStr(args.ate),
      dateField: args.campo_data === 'criada' ? 'created' : 'mentioned',
      includeDone: args.incluir_feitas === true,
      limit: typeof args.limite === 'number' ? args.limite : undefined,
    });
    return { content: serializeNotesForLlm(notes, d.now), noteIds: notes.map((n) => n.id) };
  }

  if (call.name === 'ver_nota') {
    const n = typeof args.id === 'string' ? await getNote(d.db, args.id) : null;
    if (!n) return { content: 'erro: nota não encontrada', noteIds: [] };
    return { content: serializeNotesForLlm([n], d.now), noteIds: [n.id] };
  }

  return { content: `erro: ferramenta desconhecida "${call.name}"`, noteIds: [] };
}
