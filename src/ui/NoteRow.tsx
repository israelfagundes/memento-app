import { MaterialIcons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import type { Note } from '@/domain/types';
import { noteStatusLabel, type DisplayPaused } from '@/lib/noteStatus';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export function NoteRow({
  note,
  paused,
  onPress,
  onRetry,
}: {
  note: Note;
  paused: DisplayPaused;
  onPress: () => void;
  onRetry: () => void;
}) {
  const { colors } = useTheme();
  const status = noteStatusLabel(note, paused);
  const failed = status?.kind === 'failed';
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
        {status ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            {status.kind === 'working' ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
            {status.kind === 'waiting' ? (
              <MaterialIcons
                name={paused === 'network' ? 'cloud-off' : paused === 'unreachable' ? 'sync-problem' : 'vpn-key'}
                size={14}
                color={colors.textMuted}
              />
            ) : null}
            <Text numberOfLines={1} style={[type.small, { color: failed ? colors.danger : colors.textMuted, flexShrink: 1 }]}>
              {status.text}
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
