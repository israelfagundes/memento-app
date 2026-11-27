import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import type { QueueStatus } from '@/core/AppContext';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const MESSAGES = {
  no_key: { text: 'Configure sua chave da OpenAI para processar as notas.', action: true },
  auth: { text: 'A chave da OpenAI foi recusada. Confira em Configurações.', action: true },
  network: { text: 'Sem conexão. As notas serão processadas quando a rede voltar.', action: false },
} as const;

export function QueueBanner({ status }: { status: QueueStatus }) {
  const { colors } = useTheme();
  if (!status.paused) return null;
  const m = MESSAGES[status.paused];
  return (
    <Pressable
      disabled={!m.action}
      onPress={() => router.push('/settings')}
      accessibilityRole={m.action ? 'link' : 'text'}
      style={{ marginHorizontal: space.lg, marginBottom: space.sm, padding: space.md, borderRadius: 12, backgroundColor: colors.surface }}
    >
      <Text style={[type.small, { color: colors.text }]}>
        {m.text}
        {m.action ? <Text style={{ fontWeight: '600' }}> Abrir Configurações</Text> : null}
      </Text>
    </Pressable>
  );
}
