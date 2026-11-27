import { Drawer } from 'expo-router/drawer';

import { useTheme } from '@/theme/useTheme';

export default function DrawerLayout() {
  const { colors } = useTheme();
  return (
    <Drawer
      screenOptions={{
        headerShadowVisible: false,
        headerTintColor: colors.text,
        headerStyle: { backgroundColor: colors.bg },
        drawerStyle: { backgroundColor: colors.bg },
        drawerActiveTintColor: colors.text,
        drawerInactiveTintColor: colors.textMuted,
        drawerActiveBackgroundColor: colors.surface,
      }}
    >
      <Drawer.Screen name="index" options={{ drawerLabel: 'Notas', title: 'Notas' }} />
      <Drawer.Screen name="chat/index" options={{ drawerLabel: 'Conversar', title: 'Conversar' }} />
      <Drawer.Screen name="settings" options={{ drawerLabel: 'Configurações', title: 'Configurações' }} />
    </Drawer>
  );
}
