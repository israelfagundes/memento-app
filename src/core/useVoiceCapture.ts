import * as Haptics from 'expo-haptics';
import { toast } from 'sonner-native';
import { useCallback, useEffect, useReducer, useRef } from 'react';

import { MAX_RECORDING_MS, MIN_RECORDING_MS, micReducer, type MicEvent } from '@/domain/micMachine';

import { deleteAudio } from './audioFiles';
import { useRecorder } from './useRecorder';

/**
 * Orquestra o gesto do microfone (micReducer) com o gravador.
 * onRecorded recebe o arquivo temporário; quem chama decide se vira nota ou pergunta.
 */
export function useVoiceCapture(onRecorded: (r: { uri: string; durationMs: number }) => void | Promise<void>) {
  const [state, dispatch] = useReducer(micReducer, 'idle');
  const rec = useRecorder();
  const prev = useRef(state);
  const onRecordedRef = useRef(onRecorded);
  useEffect(() => {
    onRecordedRef.current = onRecorded;
  }, [onRecorded]);

  useEffect(() => {
    const from = prev.current;
    prev.current = state;
    if (from === state) return;
    if (from === 'idle' && (state === 'recording' || state === 'locked')) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      rec.start().then((ok) => {
        if (!ok) {
          toast.error('Sem acesso ao microfone', { description: 'Permita o uso do microfone nas configurações do Android para gravar.' });
          dispatch({ type: 'reset' });
        }
      });
    } else if (from === 'recording' && state === 'locked') {
      Haptics.selectionAsync();
    } else if (state === 'cancelled') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      rec.cancel().finally(() => dispatch({ type: 'reset' }));
    } else if (state === 'finished') {
      (async () => {
        const r = await rec.stop();
        dispatch({ type: 'reset' });
        if (!r) return;
        if (r.durationMs < MIN_RECORDING_MS) {
          deleteAudio(r.uri);
          toast('Segure para gravar', { description: 'Mantenha o microfone pressionado enquanto fala.', duration: 2000 });
          return;
        }
        try {
          await onRecordedRef.current(r);
        } catch (e) {
          console.warn('[gravação] falha ao salvar', e);
          deleteAudio(r.uri);
          toast.error('Não foi possível salvar a gravação', { description: 'Tente gravar de novo.' });
        }
      })();
    }
  }, [state, rec]);

  // Limite de 5 minutos.
  useEffect(() => {
    if ((state === 'recording' || state === 'locked') && rec.elapsedMs >= MAX_RECORDING_MS) dispatch({ type: 'timeout' });
  }, [state, rec.elapsedMs]);

  const send = useCallback((e: MicEvent) => dispatch(e), []);
  return { state, dispatch: send, elapsedMs: rec.elapsedMs, levels: rec.levels };
}
