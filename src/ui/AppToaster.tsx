import { Toaster } from 'sonner-native';

import { radius, space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** Toasts no topo (o rodapé é da barra de composição), com os tokens do app. */
export function AppToaster() {
  const { colors, scheme } = useTheme();
  return (
    <Toaster
      theme={scheme}
      position="top-center"
      duration={3500}
      visibleToasts={3}
      swipeToDismissDirection="up"
      toastOptions={{
        style: {
          backgroundColor: colors.surface,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          paddingHorizontal: space.lg,
        },
        titleStyle: { ...type.bodyStrong, color: colors.text },
        descriptionStyle: { ...type.small, color: colors.textMuted },
        actionButtonStyle: { backgroundColor: colors.accent, borderRadius: 999 },
        actionButtonTextStyle: { ...type.small, fontWeight: '600', color: colors.accentText },
      }}
    />
  );
}
