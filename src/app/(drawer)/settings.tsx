import { Text, View } from 'react-native';

import { useTheme } from '@/theme/useTheme';

export default function Screen() {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.textMuted }}>settings</Text>
    </View>
  );
}
