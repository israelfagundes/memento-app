import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import type { QueueStatus } from '@/core/AppContext';
import { queueBannerText } from '@/lib/noteStatus';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export function QueueBanner({ status }: { status: QueueStatus }) {
  const { colors } = useTheme();
  const text = queueBannerText(status);
  if (!text) return null;
  const toSettings = status.paused === 'no_key' || status.paused === 'auth';
  return (
    <Pressable
      disabled={!toSettings}
      onPress={() => router.push('/settings')}
      accessibilityRole={toSettings ? 'link' : 'text'}
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        marginHorizontal: space.lg,
        marginBottom: space.sm,
        padding: space.md,
        borderRadius: 12,
        backgroundColor: colors.surface,
      }}
    >
      <MaterialIcons
        name={status.paused === 'network' ? 'cloud-off' : status.paused === 'unreachable' ? 'sync-problem' : 'vpn-key'}
        size={18}
        color={colors.text}
      />
      <Text style={[type.small, { color: colors.text, flex: 1 }]}>
        {text}
        {toSettings ? <Text style={{ fontWeight: '600' }}> Abrir Configurações</Text> : null}
      </Text>
    </Pressable>
  );
}
