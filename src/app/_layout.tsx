import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { Drawer } from 'expo-router/drawer';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AppProvider } from '@/core/AppContext';
import { useTheme } from '@/theme/useTheme';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppProvider>
        <ThemedDrawer />
      </AppProvider>
    </GestureHandlerRootView>
  );
}

function ThemedDrawer() {
  const { colors, scheme } = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider
      value={{
        ...base,
        colors: {
          ...base.colors,
          background: colors.bg,
          card: colors.bg,
          text: colors.text,
          border: colors.border,
          primary: colors.accent,
        },
      }}
    >
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Drawer
        screenOptions={{
          headerShadowVisible: false,
          headerTintColor: colors.text,
          drawerActiveTintColor: colors.text,
          drawerInactiveTintColor: colors.textMuted,
          drawerActiveBackgroundColor: colors.surface,
        }}
      >
        <Drawer.Screen name="index" options={{ drawerLabel: 'Notas', title: 'Notas' }} />
        <Drawer.Screen name="chat/index" options={{ drawerLabel: 'Conversar', title: 'Conversar' }} />
        <Drawer.Screen name="settings" options={{ drawerLabel: 'Configurações', title: 'Configurações' }} />
      </Drawer>
    </ThemeProvider>
  );
}
