import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { INTRO_MARK_SIZE, MARK_BAR_RATIO, MARK_BARS } from '@/theme/brand';
import { tokens } from '@/theme/tokens';

const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const WAVE_MS = 560;
const FADE_MS = 240;

function Bar({ index, wave, color }: { index: number; wave: SharedValue<number>; color: string }) {
  const [top, bottom] = MARK_BARS[index];
  const size = INTRO_MARK_SIZE;
  const width = size * MARK_BAR_RATIO;
  const gap = (size - MARK_BARS.length * width) / (MARK_BARS.length - 1);
  const style = useAnimatedStyle(() => {
    // Uma onda atravessa as barras da esquerda para a direita, como uma voz passando.
    const local = Math.min(1, Math.max(0, (wave.get() - index * 0.1) / 0.6));
    return { transform: [{ scaleY: interpolate(Math.sin(local * Math.PI), [0, 1], [1, 0.55]) }] };
  });
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: index * (width + gap),
          top: top * size,
          width,
          height: (bottom - top) * size,
          borderRadius: width / 2,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
}

/**
 * Continuação da splash nativa: mesma marca, mesmo lugar. Quando o app está pronto, uma onda
 * passa pelas barras e a tela se dissolve no app. Com "reduzir movimento", só o fade.
 */
export function BrandIntro({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const dark = useColorScheme() === 'dark';
  const reduced = useReducedMotion();
  const wave = useSharedValue(0);
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (!ready) return;
    const fade = () => {
      'worklet';
      opacity.set(
        withTiming(0, { duration: FADE_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.Never }, (fin) => fin && scheduleOnRN(onDone)),
      );
    };
    if (reduced) {
      fade();
      return;
    }
    wave.set(withTiming(1, { duration: WAVE_MS, easing: EASE_IN_OUT }, () => fade()));
  }, [ready, reduced, wave, opacity, onDone]);

  const containerStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const colors = dark ? tokens.dark : tokens.light;

  return (
    <Animated.View
      pointerEvents={ready ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }, containerStyle]}
      onLayout={() => SplashScreen.hideAsync()}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={{ width: INTRO_MARK_SIZE, height: INTRO_MARK_SIZE }}>
        {MARK_BARS.map((_, i) => (
          <Bar key={i} index={i} wave={wave} color={colors.text} />
        ))}
      </View>
    </Animated.View>
  );
}
