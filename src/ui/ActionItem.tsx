import { MaterialIcons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import type { NoteAction } from '@/domain/types';
import { formatDateChip } from '@/lib/time';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export function ActionItem({ action, onToggle, onLongPress }: { action: NoteAction; onToggle: () => void; onLongPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onToggle}
      onLongPress={onLongPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: action.done }}
      accessibilityHint="Segure para editar ou remover"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space.md,
        paddingVertical: space.sm,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <MaterialIcons
        name={action.done ? 'check-box' : 'check-box-outline-blank'}
        size={22}
        color={action.done ? colors.textMuted : colors.text}
      />
      <View style={{ flex: 1 }}>
        <Text
          style={[
            type.body,
            { color: action.done ? colors.textMuted : colors.text, textDecorationLine: action.done ? 'line-through' : 'none' },
          ]}
        >
          {action.text}
        </Text>
        {action.dueDate ? <Text style={[type.small, { color: colors.textMuted }]}>{formatDateChip(action.dueDate, null)}</Text> : null}
      </View>
    </Pressable>
  );
}
