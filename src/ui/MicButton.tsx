import { MaterialIcons } from '@expo/vector-icons';
import { View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { CANCEL_DX, LOCK_DY, type MicEvent, type MicState } from '@/domain/micMachine';
import { useTheme } from '@/theme/useTheme';

const SNAP = { duration: 300, dampingRatio: 0.8 };

/** Segurar grava; arrastar para cima trava; para a esquerda cancela. Movimento fica na UI thread. */
export function MicButton({ state, dispatch }: { state: MicState; dispatch: (e: MicEvent) => void }) {
  const { colors } = useTheme();
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const crossed = useSharedValue(false);

  const pan = usePanGesture({
    activateAfterLongPress: 150,
    onActivate: () => {
      'worklet';
      crossed.set(false);
      scheduleOnRN(dispatch, { type: 'press' });
    },
    onUpdate: (e) => {
      'worklet';
      if (crossed.get()) return;
      tx.set(Math.min(0, e.translationX));
      ty.set(Math.min(0, e.translationY));
      if (e.translationX <= CANCEL_DX || e.translationY <= LOCK_DY) {
        crossed.set(true);
        tx.set(withSpring(0, SNAP));
        ty.set(withSpring(0, SNAP));
        scheduleOnRN(dispatch, { type: 'move', dx: e.translationX, dy: e.translationY });
      }
    },
    onFinalize: () => {
      'worklet';
      tx.set(withSpring(0, SNAP));
      ty.set(withSpring(0, SNAP));
      scheduleOnRN(dispatch, { type: 'release' });
    },
  });

  const recording = state === 'recording';
  const buttonStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.get() }, { translateY: ty.get() }, { scale: recording ? 1.25 : 1 }],
  }));
  const lockStyle = useAnimatedStyle(() => ({
    opacity: recording ? 0.5 + Math.min(0.5, -ty.get() / -LOCK_DY / 2) : 0,
    transform: [{ translateY: ty.get() / 2 }],
  }));

  return (
    <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            bottom: 64,
            width: 36,
            height: 56,
            borderRadius: 18,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.surfaceStrong,
          },
          lockStyle,
        ]}
      >
        <MaterialIcons name="lock-outline" size={18} color={colors.text} />
        <MaterialIcons name="keyboard-arrow-up" size={18} color={colors.textMuted} />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel="Gravar nota de voz"
          accessibilityHint="Segure para gravar. Arraste para cima para travar ou para a esquerda para cancelar."
          style={[
            {
              width: 40,
              height: 40,
              borderRadius: 20,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: recording ? colors.accent : 'transparent',
            },
            buttonStyle,
          ]}
        >
          <MaterialIcons name="mic" size={24} color={recording ? colors.accentText : colors.text} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
