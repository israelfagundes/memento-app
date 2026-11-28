import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { createOpenAI } from '@/ai/openai/index';
import type { AiClients } from '@/ai/ports';
import { openExpoDb } from '@/db/expo';
import type { SqlDb } from '@/db/types';
import { createProcessor, type Processor } from '@/domain/queue';
import type { DisplayPaused } from '@/lib/noteStatus';
import { ThemePrefContext, type ThemePref } from '@/theme/useTheme';

import * as settings from './settings';
import { useProcessingQueue } from './useProcessingQueue';

export interface QueueStatus {
  paused: DisplayPaused;
  pendingCount: number;
}

interface AppState {
  db: SqlDb;
  processor: Processor;
  ai: AiClients | null;
  queueStatus: QueueStatus;
  /** Incrementa sempre que a fila conclui algo ou os dados mudam: telas usam para recarregar. */
  dataVersion: number;
  bumpData(): void;
  /** Roda a fila agora; resolve quando a rodada termina. */
  kickQueue(): Promise<void>;
  refreshAi(): Promise<void>;
  themePref: ThemePref;
  setThemePref(p: ThemePref): Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp fora do AppProvider');
  return v;
}

export function AppProvider({ children, onReady }: { children: ReactNode; onReady?: () => void }) {
  const [core, setCore] = useState<{ db: SqlDb; processor: Processor } | null>(null);
  const [ai, setAi] = useState<AiClients | null>(null);
  const aiRef = useRef<AiClients | null>(null);
  const [themePref, setThemePrefState] = useState<ThemePref>('system');
  const [dataVersion, setDataVersion] = useState(0);

  const refreshAi = useCallback(async () => {
    const [key, model] = await Promise.all([settings.getApiKey(), settings.getChatModel()]);
    const clients = key ? createOpenAI({ apiKey: key, chatModel: model }) : null;
    aiRef.current = clients;
    setAi(clients);
  }, []);

  useEffect(() => {
    (async () => {
      const [opened] = await Promise.all([openExpoDb(), refreshAi(), settings.getThemePref().then(setThemePrefState)]);
      setCore({
        db: opened,
        processor: createProcessor({
          db: opened,
          ai: () => aiRef.current,
          onExtracted: (i) => console.log('[extração]', i.createdAt, JSON.stringify(i.text.slice(0, 80)), JSON.stringify(i.extraction)),
          onError: ({ step, error }) =>
            console.warn(
              `[fila] ${step} falhou:`,
              (error as { kind?: string })?.kind ?? 'erro',
              '-',
              error instanceof Error ? error.message : String(error),
            ),
        }),
      });
      onReady?.();
    })();
  }, [refreshAi, onReady]);

  const processor = core?.processor ?? null;
  const bumpData = useCallback(() => setDataVersion((v) => v + 1), []);
  const { status: queueStatus, kick } = useProcessingQueue(processor, bumpData);

  useEffect(() => {
    if (ai) kick();
  }, [ai, kick]);

  const setThemePref = useCallback(async (p: ThemePref) => {
    setThemePrefState(p);
    await settings.setThemePref(p);
  }, []);

  if (!core || !processor) {
    return (
      <ThemePrefContext.Provider value={themePref}>
        <View style={{ flex: 1 }} />
      </ThemePrefContext.Provider>
    );
  }

  return (
    <Ctx.Provider
      value={{ db: core.db, processor, ai, queueStatus, dataVersion, bumpData, kickQueue: kick, refreshAi, themePref, setThemePref }}
    >
      <ThemePrefContext.Provider value={themePref}>{children}</ThemePrefContext.Provider>
    </Ctx.Provider>
  );
}
