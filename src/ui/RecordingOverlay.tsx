import { MaterialIcons } from '@expo/vector-icons';
import { Text, View } from 'react-native';

import type { MicState } from '@/domain/micMachine';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { IconButton } from './IconButton';

const fmt = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Conteúdo da barra de composição durante a gravação: timer, onda sonora e dica de cancelar. */
export function RecordingOverlay({
  state,
  elapsedMs,
  levels,
  onCancel,
}: {
  state: MicState;
  elapsedMs: number;
  levels: number[];
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const locked = state === 'locked';
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 }}>
      {locked ? <IconButton name="delete-outline" label="Descartar gravação" onPress={onCancel} size={22} /> : null}
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger }} />
      <Text
        style={[type.bodyStrong, { color: colors.text, fontVariant: ['tabular-nums'] }]}
        accessibilityLabel={`Gravando, ${fmt(elapsedMs)}`}
      >
        {fmt(elapsedMs)}
      </Text>
      {locked ? (
        <View style={{ flex: 1, height: 28, flexDirection: 'row', alignItems: 'center', gap: 2, overflow: 'hidden' }}>
          {levels.map((l, i) => (
            <View key={i} style={{ width: 3, height: Math.max(3, l * 28), borderRadius: 2, backgroundColor: colors.textMuted }} />
          ))}
        </View>
      ) : (
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
          <MaterialIcons name="chevron-left" size={18} color={colors.textMuted} />
          <Text style={[type.small, { color: colors.textMuted }]}>deslize para cancelar</Text>
        </View>
      )}
    </View>
  );
}
