import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';

import { deleteAudio } from './audioFiles';

/** AAC mono 32 kbps em .m4a (spec §4.1). */
const OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: '.m4a',
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 32000,
  isMeteringEnabled: true,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
};

export function useRecorder() {
  const recorder = useAudioRecorder(OPTIONS);
  const state = useAudioRecorderState(recorder, 100);
  const starting = useRef<Promise<boolean> | null>(null);
  const [levels, setLevels] = useState<number[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopSampling = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }, []);

  // Amostra o nível de áudio a ~10 Hz para a onda sonora (não por frame).
  const startSampling = useCallback(() => {
    stopSampling();
    setLevels([]);
    timer.current = setInterval(() => {
      const m = recorder.getStatus().metering;
      if (m === undefined) return;
      const level = Math.max(0, Math.min(1, (m + 60) / 60));
      setLevels((l) => [...l.slice(-39), level]);
    }, 100);
  }, [recorder, stopSampling]);

  useEffect(() => stopSampling, [stopSampling]);

  const start = useCallback(async (): Promise<boolean> => {
    const p = (async () => {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) return false;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      startSampling();
      return true;
    })();
    starting.current = p;
    try {
      return await p;
    } catch (e) {
      console.warn('[gravação] falha ao iniciar', e);
      return false;
    }
  }, [recorder, startSampling]);

  /** Para e devolve a gravação (ou null se nada foi gravado). */
  const stop = useCallback(async (): Promise<{ uri: string; durationMs: number } | null> => {
    const ok = await starting.current?.catch(() => false);
    starting.current = null;
    stopSampling();
    if (!ok) return null;
    const durationMs = recorder.getStatus().durationMillis;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    return recorder.uri ? { uri: recorder.uri, durationMs } : null;
  }, [recorder, stopSampling]);

  const cancel = useCallback(async () => {
    const r = await stop();
    deleteAudio(r?.uri ?? null);
  }, [stop]);

  return { start, stop, cancel, elapsedMs: state.durationMillis, levels };
}
