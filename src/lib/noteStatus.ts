import type { Note } from '@/domain/types';
import type { RunResult } from '@/domain/queue';

import { formatDuration } from './time';

type Paused = RunResult['paused'];

/**
 * O que mostrar numa nota ainda não pronta. "waiting" = salva, esperando algo externo (sem spinner);
 * "working" = a fila está de fato trabalhando nela.
 */
export function noteStatusLabel(
  note: Pick<Note, 'source' | 'text' | 'audioDurationMs' | 'status'>,
  paused: Paused,
): { kind: 'waiting' | 'working' | 'failed'; text: string } | null {
  if (note.status === 'ready') return null;
  if (note.status === 'failed') return { kind: 'failed', text: 'Falhou, toque para tentar de novo' };
  const untranscribed = note.source === 'voice' && !note.text.trim();
  if (note.status === 'pending' && paused) {
    const saved = untranscribed ? `Áudio salvo${note.audioDurationMs ? ` (${formatDuration(note.audioDurationMs)})` : ''}` : 'Salva';
    const why =
      paused === 'network' ? 'aguardando conexão' : paused === 'no_key' ? 'configure a chave da OpenAI' : 'confira a chave da OpenAI';
    return { kind: 'waiting', text: `${saved} · ${why}` };
  }
  if (note.status === 'pending') return { kind: 'working', text: 'Na fila…' };
  return { kind: 'working', text: untranscribed ? 'Transcrevendo…' : 'Organizando…' };
}

const notas = (n: number) => `${n} ${n === 1 ? 'nota' : 'notas'}`;

/** Texto do aviso da fila (null = sem aviso). */
export function queueBannerText(s: { paused: Paused; pendingCount: number }): string | null {
  const n = s.pendingCount;
  if (s.paused === 'network')
    return n
      ? `Sem conexão. ${notas(n)} aguardando; ${n === 1 ? 'será processada' : 'serão processadas'} quando a internet voltar.`
      : 'Sem conexão.';
  if (s.paused === 'no_key') return n ? `${notas(n)} aguardando a chave da OpenAI.` : 'Configure sua chave da OpenAI.';
  if (s.paused === 'auth') return `A chave da OpenAI foi recusada.${n ? ` ${notas(n)} aguardando.` : ''}`;
  return null;
}
