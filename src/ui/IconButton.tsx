import { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/useTheme';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

export function IconButton({
  name,
  label,
  onPress,
  variant = 'plain',
  size = 24,
  disabled,
  style,
}: {
  name: IconName;
  label: string;
  onPress?: () => void;
  variant?: 'plain' | 'filled';
  size?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const filled = variant === 'filled';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        {
          width: size + 16,
          height: size + 16,
          borderRadius: 999,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: filled ? colors.accent : 'transparent',
          opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
        },
        style,
      ]}
    >
      <MaterialIcons name={name} size={size} color={filled ? colors.accentText : colors.text} />
    </Pressable>
  );
}
