import type { ChatMsg } from '@/ai/ports';
import { calendarPt, isValidHm, isValidYmd, weekdayPt } from '@/lib/time';

import { NOTE_KINDS, type Extraction, type NoteKind } from './types';

export const EXTRACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'kind', 'dates', 'actions', 'people'],
  properties: {
    title: { type: 'string', description: 'Título curto e descritivo (até 60 caracteres).' },
    kind: { type: 'string', enum: NOTE_KINDS },
    dates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'time', 'label'],
        properties: {
          date: { type: 'string', description: 'YYYY-MM-DD absoluto' },
          time: { type: ['string', 'null'], description: 'HH:mm ou null' },
          label: { type: 'string', description: 'Trecho original da nota, ex.: "sexta que vem"' },
        },
      },
    },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'due_date'],
        properties: {
          text: { type: 'string' },
          due_date: { type: ['string', 'null'], description: 'YYYY-MM-DD absoluto ou null' },
        },
      },
    },
    people: { type: 'array', items: { type: 'string' } },
  },
} as const;

export function buildExtractionRequest(
  text: string,
  createdAtIso: string,
): { system: string; messages: ChatMsg[]; schemaName: 'note_extraction'; schema: object } {
  const ymd = createdAtIso.slice(0, 10);
  const hm = createdAtIso.slice(11, 16);
  const offset = createdAtIso.slice(19) || 'local';
  const system = `Você organiza notas pessoais em português (pt-BR).
A nota foi criada em ${weekdayPt(ymd)}, ${ymd} ${hm} (${offset}).

Calendário a partir do dia da nota (use estas datas; não faça contas de cabeça):
${calendarPt(ymd, 21)}

Extraia da nota:
- title: título curto e descritivo (até 60 caracteres), sem aspas.
- kind: "task" (algo a fazer), "reminder" (compromisso/lembrete com data), "idea" (ideia), "log" (registro do que aconteceu) ou "other".
- dates: TODAS as datas mencionadas, resolvidas para datas ABSOLUTAS (YYYY-MM-DD) a partir do momento de criação acima.
  "hoje" = ${ymd}. "amanhã" = dia seguinte. "sexta" sem qualificador = a próxima sexta a partir da criação
  (se a nota foi criada numa sexta e o contexto indica o próprio dia, é a mesma data). "dia 10" = o próximo dia 10.
  time em HH:mm quando houver horário, senão null. label = o trecho original ("sexta que vem às 9h").
- actions: só coisas que a pessoa precisa fazer, no infinitivo ("Ligar pro contador"), com due_date absoluta ou null.
- people: nomes de pessoas citadas.
Não invente nada que não esteja na nota. Listas vazias quando não houver.`;
  return { system, messages: [{ role: 'user', content: text }], schemaName: 'note_extraction', schema: EXTRACTION_SCHEMA };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function normalizeExtraction(raw: unknown): Extraction {
  const r = isObj(raw) ? raw : {};
  const title = str(r.title).slice(0, 60) || 'Nota';
  const kind: NoteKind = NOTE_KINDS.includes(r.kind as NoteKind) ? (r.kind as NoteKind) : 'other';

  const dates = (Array.isArray(r.dates) ? r.dates : [])
    .filter(isObj)
    .filter((d) => isValidYmd(d.date))
    .map((d) => ({ date: d.date as string, time: isValidHm(d.time) ? (d.time as string) : null, label: str(d.label) }));

  const actions = (Array.isArray(r.actions) ? r.actions : [])
    .filter(isObj)
    .map((a) => ({ text: str(a.text), dueDate: isValidYmd(a.due_date) ? (a.due_date as string) : null }))
    .filter((a) => a.text.length > 0);

  const seen = new Set<string>();
  const people: string[] = [];
  for (const p of Array.isArray(r.people) ? r.people : []) {
    const name = str(p);
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      people.push(name);
    }
  }
  return { title, kind, dates, actions, people };
}
