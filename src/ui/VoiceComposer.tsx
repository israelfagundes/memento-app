import { useVoiceCapture } from '@/core/useVoiceCapture';

import { ComposerBar } from './ComposerBar';
import { IconButton } from './IconButton';
import { MicButton } from './MicButton';
import { RecordingOverlay } from './RecordingOverlay';

/** Barra de composição com texto + voz. Usada na home (nota) e no chat (mensagem). */
export function VoiceComposer({
  onSendText,
  onRecorded,
  placeholder,
  capture,
}: {
  onSendText: (text: string) => void | Promise<void>;
  onRecorded: (r: { uri: string; durationMs: number }) => void | Promise<void>;
  placeholder?: string;
  /** Permite ao pai controlar a captura (ex.: atalho que inicia travado). */
  capture?: ReturnType<typeof useVoiceCapture>;
}) {
  const own = useVoiceCapture(onRecorded);
  const c = capture ?? own;
  const active = c.state === 'recording' || c.state === 'locked';

  return (
    <>
      <ComposerBar
        onSendText={onSendText}
        placeholder={placeholder}
        overlay={
          active ? (
            <RecordingOverlay
              state={c.state}
              elapsedMs={c.elapsedMs}
              levels={c.levels}
              onCancel={() => c.dispatch({ type: 'tapCancel' })}
            />
          ) : undefined
        }
        mic={
          c.state === 'locked' ? (
            <IconButton
              name="arrow-upward"
              label="Enviar gravação"
              variant="filled"
              size={22}
              onPress={() => c.dispatch({ type: 'tapSend' })}
            />
          ) : (
            <MicButton state={c.state} dispatch={c.dispatch} />
          )
        }
      />
    </>
  );
}
