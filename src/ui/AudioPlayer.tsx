import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Text, View } from 'react-native';

import { formatDuration } from '@/lib/time';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { IconButton } from './IconButton';

export function AudioPlayer({ uri, fallbackDurationMs }: { uri: string; fallbackDurationMs: number | null }) {
  const { colors } = useTheme();
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const durationMs = (status.duration || 0) * 1000 || fallbackDurationMs || 0;
  const posMs = (status.currentTime || 0) * 1000;
  const progress = durationMs > 0 ? Math.min(1, posMs / durationMs) : 0;

  const toggle = () => {
    if (status.playing) player.pause();
    else {
      if (status.didJustFinish || (durationMs > 0 && posMs >= durationMs - 50)) player.seekTo(0);
      player.play();
    }
  };

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.sm,
        paddingRight: space.lg,
        borderRadius: 999,
        backgroundColor: colors.surface,
      }}
    >
      <IconButton
        name={status.playing ? 'pause' : 'play-arrow'}
        label={status.playing ? 'Pausar áudio' : 'Ouvir áudio'}
        variant="filled"
        size={22}
        onPress={toggle}
      />
      <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.surfaceStrong, overflow: 'hidden' }}>
        <View style={{ width: `${progress * 100}%`, height: 4, backgroundColor: colors.text }} />
      </View>
      <Text style={[type.small, { color: colors.textMuted, fontVariant: ['tabular-nums'] }]}>
        {status.playing || posMs > 0 ? formatDuration(posMs) : formatDuration(durationMs)}
      </Text>
    </View>
  );
}
