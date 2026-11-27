import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AppProvider } from '@/core/AppContext';
import { useTheme } from '@/theme/useTheme';
import { BrandIntro } from '@/ui/BrandIntro';

// A splash nativa fica até a abertura animada assumir (BrandIntro).
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const onIntroDone = useCallback(() => setIntroDone(true), []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppProvider onReady={onReady}>
        <ThemedStack />
      </AppProvider>
      {introDone ? null : <BrandIntro ready={ready} onDone={onIntroDone} />}
    </GestureHandlerRootView>
  );
}

function ThemedStack() {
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
      <Stack screenOptions={{ headerShadowVisible: false, headerTintColor: colors.text, headerStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
        <Stack.Screen name="note/[id]" options={{ title: '' }} />
      </Stack>
    </ThemeProvider>
  );
}
