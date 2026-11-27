import { Text, View } from 'react-native';

import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export function EmptyState({ title, body }: { title: string; body: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl, gap: space.sm }}>
      <Text style={[type.title, { color: colors.text, textAlign: 'center' }]}>{title}</Text>
      <Text style={[type.body, { color: colors.textMuted, textAlign: 'center' }]}>{body}</Text>
    </View>
  );
}
