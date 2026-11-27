import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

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
  const [hint, setHint] = useState<string | null>(null);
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
      setHint(null);
      rec.start().then((ok) => {
        if (!ok) {
          setHint('Permita o uso do microfone para gravar.');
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
          setHint('Segure para gravar.');
          return;
        }
        await onRecordedRef.current(r);
      })();
    }
  }, [state, rec]);

  // Limite de 5 minutos.
  useEffect(() => {
    if ((state === 'recording' || state === 'locked') && rec.elapsedMs >= MAX_RECORDING_MS) dispatch({ type: 'timeout' });
  }, [state, rec.elapsedMs]);

  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 2500);
    return () => clearTimeout(t);
  }, [hint]);

  const send = useCallback((e: MicEvent) => dispatch(e), []);
  return { state, dispatch: send, elapsedMs: rec.elapsedMs, levels: rec.levels, hint };
}
