import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import type { Proposal } from '@/domain/proposals';
import { radius, space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const RESOLVED: Record<Exclude<Proposal['status'], 'pending'>, string> = {
  confirmed: 'Feito',
  cancelled: 'Cancelado',
  failed: 'Não foi possível aplicar',
};

export function ProposalCard({
  proposal,
  onConfirm,
  onCancel,
}: {
  proposal: Proposal;
  onConfirm: () => Promise<void>;
  onCancel: () => Promise<void>;
}) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<void>, success?: boolean) => async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      if (success) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      setBusy(false);
    }
  };
  const pending = proposal.status === 'pending';
  return (
    <View
      style={{ marginTop: space.sm, padding: space.md, gap: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border }}
    >
      <Text style={[type.body, { color: colors.text }]}>{proposal.summary}</Text>
      {pending ? (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
          <Pressable
            disabled={busy}
            onPress={run(onConfirm, true)}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            style={({ pressed }) => ({
              paddingHorizontal: space.lg,
              paddingVertical: space.sm,
              borderRadius: 999,
              backgroundColor: colors.accent,
              opacity: busy ? 0.5 : pressed ? 0.7 : 1,
            })}
          >
            <Text style={[type.bodyStrong, { color: colors.accentText }]}>Confirmar</Text>
          </Pressable>
          <Pressable
            disabled={busy}
            onPress={run(onCancel)}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            style={({ pressed }) => ({
              paddingHorizontal: space.lg,
              paddingVertical: space.sm,
              borderRadius: 999,
              opacity: busy ? 0.5 : pressed ? 0.6 : 1,
            })}
          >
            <Text style={[type.bodyStrong, { color: colors.text }]}>Cancelar</Text>
          </Pressable>
          {busy ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
        </View>
      ) : (
        <Text style={[type.small, { color: proposal.status === 'failed' ? colors.danger : colors.textMuted }]}>
          {proposal.status === 'confirmed' ? '✓ ' : ''}
          {RESOLVED[proposal.status as Exclude<Proposal['status'], 'pending'>]}
        </Text>
      )}
    </View>
  );
}
