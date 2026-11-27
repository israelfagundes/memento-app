import { useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { useTheme } from '@/theme/useTheme';

// Placeholder: a tela da nota é implementada na Task 13.
export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.textMuted }}>{id}</Text>
    </View>
  );
}
