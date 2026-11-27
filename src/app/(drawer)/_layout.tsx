import { Drawer } from 'expo-router/drawer';

import { useTheme } from '@/theme/useTheme';
import { DrawerContent } from '@/ui/DrawerContent';

export default function DrawerLayout() {
  const { colors } = useTheme();
  return (
    <Drawer
      drawerContent={(props) => <DrawerContent {...props} />}
      screenOptions={{
        headerShadowVisible: false,
        headerTintColor: colors.text,
        headerStyle: { backgroundColor: colors.bg },
        drawerStyle: { backgroundColor: colors.bg },
      }}
    >
      <Drawer.Screen name="index" options={{ title: 'Notas' }} />
      <Drawer.Screen name="chat/index" options={{ title: 'Conversar' }} />
      <Drawer.Screen name="chat/[id]" options={{ title: 'Conversar' }} />
      <Drawer.Screen name="settings" options={{ title: 'Configurações' }} />
    </Drawer>
  );
}
