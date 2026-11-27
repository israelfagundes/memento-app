import { MaterialIcons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import type { Note } from '@/domain/types';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export function NoteRow({ note, onPress, onRetry }: { note: Note; onPress: () => void; onRetry: () => void }) {
  const { colors } = useTheme();
  const busy = note.status === 'pending' || note.status === 'processing';
  const failed = note.status === 'failed';
  const title = note.title ?? (note.text ? note.text.slice(0, 60) : note.source === 'voice' ? 'Nota de voz' : 'Nota');
  const preview = note.title ? note.text.replace(/\s+/g, ' ') : '';

  return (
    <Pressable
      onPress={failed ? onRetry : onPress}
      accessibilityRole="button"
      accessibilityHint={failed ? 'Tentar processar de novo' : 'Abrir nota'}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: space.md,
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
        backgroundColor: pressed ? colors.surface : 'transparent',
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={[type.bodyStrong, { color: colors.text }]}>
          {title}
        </Text>
        {failed ? (
          <Text style={[type.small, { color: colors.danger }]}>Falhou, toque para tentar de novo</Text>
        ) : busy ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <ActivityIndicator size="small" color={colors.textMuted} />
            <Text style={[type.small, { color: colors.textMuted }]}>
              {note.source === 'voice' && !note.text ? 'Transcrevendo…' : 'Processando…'}
            </Text>
          </View>
        ) : preview ? (
          <Text numberOfLines={1} style={[type.small, { color: colors.textMuted }]}>
            {preview}
          </Text>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4, paddingTop: 2 }}>
        <Text style={[type.small, { color: colors.textMuted }]}>{note.createdAt.slice(11, 16)}</Text>
        {note.source === 'voice' ? (
          <MaterialIcons name="mic-none" size={16} color={colors.textMuted} accessibilityLabel="Nota de voz" />
        ) : null}
      </View>
    </Pressable>
  );
}
