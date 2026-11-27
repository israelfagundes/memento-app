// Máquina de estados do gesto do microfone (estilo WhatsApp): segurar grava,
// arrastar para cima trava, arrastar para a esquerda cancela.

export type MicState = 'idle' | 'recording' | 'locked' | 'cancelled' | 'finished';
export type MicEvent =
  | { type: 'press' }
  | { type: 'startLocked' }
  | { type: 'move'; dx: number; dy: number }
  | { type: 'release' }
  | { type: 'tapSend' }
  | { type: 'tapCancel' }
  | { type: 'timeout' }
  | { type: 'reset' };

export const LOCK_DY = -80;
export const CANCEL_DX = -100;
export const MAX_RECORDING_MS = 300_000;
/** Gravações mais curtas que isso são descartadas ("Segure para gravar"). */
export const MIN_RECORDING_MS = 500;

export function micReducer(s: MicState, e: MicEvent): MicState {
  if (e.type === 'reset') return 'idle';
  switch (s) {
    case 'idle':
      if (e.type === 'press') return 'recording';
      if (e.type === 'startLocked') return 'locked';
      return s;
    case 'recording':
      if (e.type === 'move') {
        if (e.dx <= CANCEL_DX) return 'cancelled';
        if (e.dy <= LOCK_DY) return 'locked';
        return s;
      }
      if (e.type === 'release' || e.type === 'timeout') return 'finished';
      if (e.type === 'tapCancel') return 'cancelled';
      return s;
    case 'locked':
      if (e.type === 'tapSend' || e.type === 'timeout') return 'finished';
      if (e.type === 'tapCancel') return 'cancelled';
      return s;
    default:
      return s;
  }
}
