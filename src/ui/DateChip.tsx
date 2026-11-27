import { Pressable, Text } from 'react-native';

import type { NoteDate } from '@/domain/types';
import { formatDateChip } from '@/lib/time';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export function DateChip({ date, onPress, onLongPress }: { date: NoteDate; onPress: () => void; onLongPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityHint="Toque para mudar a data, segure para remover"
      style={({ pressed }) => ({
        paddingHorizontal: space.md,
        paddingVertical: 6,
        borderRadius: 999,
        backgroundColor: pressed ? colors.surfaceStrong : colors.surface,
      })}
    >
      <Text style={[type.small, { color: colors.text }]}>
        {formatDateChip(date.date, date.time)}
        {date.label ? <Text style={{ color: colors.textMuted }}>{`  “${date.label}”`}</Text> : null}
      </Text>
    </Pressable>
  );
}
