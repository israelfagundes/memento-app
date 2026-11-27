import { useState, type ReactNode } from 'react';
import { TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { IconButton } from './IconButton';

/** Barra de composição no rodapé, estilo ChatGPT: texto + microfone (ou enviar, quando há texto). */
export function ComposerBar({
  onSendText,
  mic,
  placeholder = 'Escreva uma nota',
  overlay,
}: {
  onSendText: (text: string) => void | Promise<void>;
  /** Botão de microfone (slot); some enquanto há texto digitado. */
  mic?: ReactNode;
  placeholder?: string;
  /** Quando presente (gravando), substitui o campo de texto; o slot do microfone continua montado. */
  overlay?: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const hasText = text.trim().length > 0;

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText('');
    await onSendText(t);
  };

  return (
    <View
      style={{
        paddingHorizontal: space.md,
        paddingTop: space.sm,
        paddingBottom: Math.max(insets.bottom, space.sm),
        backgroundColor: colors.bg,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: space.xs,
          minHeight: 52,
          paddingLeft: space.lg,
          paddingRight: space.xs,
          paddingVertical: space.xs,
          borderRadius: radius.pill,
          backgroundColor: colors.surface,
        }}
      >
        {overlay ? (
          <>
            {overlay}
            {mic}
          </>
        ) : (
          <>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={placeholder}
              placeholderTextColor={colors.textMuted}
              multiline
              accessibilityLabel={placeholder}
              style={[type.body, { flex: 1, color: colors.text, maxHeight: 140, paddingVertical: space.sm }]}
            />
            {hasText ? <IconButton name="arrow-upward" label="Enviar" variant="filled" size={22} onPress={send} /> : mic}
          </>
        )}
      </View>
    </View>
  );
}
