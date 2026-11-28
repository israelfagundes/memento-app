import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { Processor } from '@/domain/queue';
import { displayPaused } from '@/lib/noteStatus';

import type { QueueStatus } from './AppContext';

const TICK_MS = 30_000;
const RECONNECT_RETRIES_MS = [3_000, 10_000];

/** Dispara a fila: ao montar, ao voltar para o app, quando a rede volta, a cada 30 s e sob demanda (kick). */
export function useProcessingQueue(processor: Processor | null, onProcessed: () => void) {
  const [status, setStatus] = useState<QueueStatus>({ paused: null, pendingCount: 0 });
  const onProcessedRef = useRef(onProcessed);
  useEffect(() => {
    onProcessedRef.current = onProcessed;
  }, [onProcessed]);

  const kick = useCallback((): Promise<void> => {
    if (!processor) return Promise.resolve();
    return (async () => {
      try {
        const r = await processor.runOnce();
        const pendingCount = await processor.pendingCount();
        console.log('[fila] rodada:', JSON.stringify(r), 'pendentes:', pendingCount);
        // Só afirma "sem conexão" se o Android confirmar que não há internet.
        let online = false;
        if (r.paused === 'network') {
          const net = await getNetworkStateAsync().catch(() => null);
          online = !!net?.isConnected && net.isInternetReachable !== false;
        }
        setStatus({ paused: displayPaused(r.paused, online), pendingCount });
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
    // Ao reconectar, o Android avisa "conectado" antes de a internet responder: tenta já e de novo em 3 s e 10 s.
    let retries: ReturnType<typeof setTimeout>[] = [];
    const netSub = addNetworkStateListener((s) => {
      console.log('[rede]', JSON.stringify(s));
      if (!s.isConnected || s.isInternetReachable === false) return;
      retries.forEach(clearTimeout);
      kick();
      retries = RECONNECT_RETRIES_MS.map((ms) => setTimeout(kick, ms));
    });
    const timer = setInterval(() => AppState.currentState === 'active' && kick(), TICK_MS);
    return () => {
      appSub.remove();
      netSub.remove();
      retries.forEach(clearTimeout);
      clearInterval(timer);
    };
  }, [processor, kick]);

  return { status, kick };
}
