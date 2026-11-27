import { addNetworkStateListener } from 'expo-network';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { Processor } from '@/domain/queue';

import type { QueueStatus } from './AppContext';

const TICK_MS = 30_000;

/** Dispara a fila: ao montar, ao voltar para o app, quando a rede volta, a cada 30 s e sob demanda (kick). */
export function useProcessingQueue(processor: Processor | null, onProcessed: () => void) {
  const [status, setStatus] = useState<QueueStatus>({ paused: null, pendingCount: 0 });
  const onProcessedRef = useRef(onProcessed);
  useEffect(() => {
    onProcessedRef.current = onProcessed;
  }, [onProcessed]);

  const kick = useCallback(() => {
    if (!processor) return;
    (async () => {
      try {
        const r = await processor.runOnce();
        const pendingCount = await processor.pendingCount();
        setStatus({ paused: r.paused, pendingCount });
        if (r.attempted > 0) onProcessedRef.current();
      } catch (e) {
        console.warn('[fila] erro inesperado', e);
      }
    })();
  }, [processor]);

  useEffect(() => {
    if (!processor) return;
    kick();
    const appSub = AppState.addEventListener('change', (s) => s === 'active' && kick());
    const netSub = addNetworkStateListener((s) => s.isConnected && kick());
    const timer = setInterval(() => AppState.currentState === 'active' && kick(), TICK_MS);
    return () => {
      appSub.remove();
      netSub.remove();
      clearInterval(timer);
    };
  }, [processor, kick]);

  return { status, kick };
}
