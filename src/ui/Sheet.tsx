import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export type SheetOption = { label: string; onPress: () => void; destructive?: boolean };

/** Folha de opções no rodapé (menu de ações e confirmações), sem Alert nativo bloqueante. */
export function Sheet({
  visible,
  title,
  message,
  options,
  onClose,
}: {
  visible: boolean;
  title?: string;
  message?: string;
  options: SheetOption[];
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={onClose} accessibilityLabel="Fechar" />
      <View
        style={{
          backgroundColor: colors.bg,
          borderTopLeftRadius: radius.md + 6,
          borderTopRightRadius: radius.md + 6,
          paddingTop: space.lg,
          paddingBottom: Math.max(insets.bottom, space.lg),
          paddingHorizontal: space.lg,
          gap: space.xs,
        }}
      >
        {title ? <Text style={[type.bodyStrong, { color: colors.text }]}>{title}</Text> : null}
        {message ? <Text style={[type.small, { color: colors.textMuted, marginBottom: space.sm }]}>{message}</Text> : null}
        {options.map((o) => (
          <Pressable
            key={o.label}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              o.onPress();
            }}
            style={({ pressed }) => ({
              paddingVertical: space.md,
              paddingHorizontal: space.sm,
              borderRadius: radius.sm,
              backgroundColor: pressed ? colors.surface : 'transparent',
            })}
          >
            <Text style={[type.body, { color: o.destructive ? colors.danger : colors.text }]}>{o.label}</Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={({ pressed }) => ({
            paddingVertical: space.md,
            paddingHorizontal: space.sm,
            borderRadius: radius.sm,
            backgroundColor: pressed ? colors.surface : 'transparent',
          })}
        >
          <Text style={[type.body, { color: colors.textMuted }]}>Cancelar</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
