import { MaterialIcons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { DrawerContentScrollView, useDrawerStatus, type DrawerContentComponentProps } from 'expo-router/drawer';
import type { ComponentProps } from 'react';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/core/AppContext';
import { deleteConversation, listConversations, type Conversation } from '@/domain/chat';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { BrandMark } from './BrandMark';
import { Sheet } from './Sheet';

function Row({
  icon,
  label,
  active,
  onPress,
  onLongPress,
}: {
  icon?: ComponentProps<typeof MaterialIcons>['name'];
  label: string;
  active?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingHorizontal: space.md,
        paddingVertical: space.md,
        borderRadius: 12,
        backgroundColor: active || pressed ? colors.surface : 'transparent',
      })}
    >
      {icon ? <MaterialIcons name={icon} size={22} color={colors.text} /> : null}
      <Text numberOfLines={1} style={[icon ? type.bodyStrong : type.body, { color: colors.text, flex: 1 }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function DrawerContent(props: DrawerContentComponentProps) {
  const { db, dataVersion, bumpData } = useApp();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const status = useDrawerStatus();
  const pathname = usePathname();
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [toDelete, setToDelete] = useState<Conversation | null>(null);

  useEffect(() => {
    let alive = true;
    listConversations(db).then((c) => alive && setConvs(c));
    return () => {
      alive = false;
    };
  }, [db, dataVersion, status]);

  const go = (fn: () => void) => {
    props.navigation.closeDrawer();
    fn();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <DrawerContentScrollView {...props} contentContainerStyle={{ paddingHorizontal: space.sm, gap: 2 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
            paddingHorizontal: space.md,
            paddingTop: space.sm,
            paddingBottom: space.lg,
          }}
        >
          <BrandMark size={26} color={colors.text} />
          <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">
            Memento
          </Text>
        </View>
        <Row icon="notes" label="Notas" active={pathname === '/'} onPress={() => go(() => router.navigate('/'))} />
        <Row icon="add-comment" label="Nova conversa" active={pathname === '/chat'} onPress={() => go(() => router.navigate('/chat'))} />
        {convs.length ? (
          <Text
            style={[type.section, { color: colors.textMuted, paddingHorizontal: space.md, paddingTop: space.xl, paddingBottom: space.sm }]}
          >
            Conversas
          </Text>
        ) : null}
        {convs.map((c) => (
          <Row
            key={c.id}
            label={c.title || 'Conversa'}
            active={pathname === `/chat/${c.id}`}
            onPress={() => go(() => router.navigate({ pathname: '/chat/[id]', params: { id: c.id } }))}
            onLongPress={() => setToDelete(c)}
          />
        ))}
      </DrawerContentScrollView>
      <View
        style={{
          paddingHorizontal: space.sm,
          paddingBottom: Math.max(insets.bottom, space.sm),
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingTop: space.sm,
        }}
      >
        <Row
          icon="settings"
          label="Configurações"
          active={pathname === '/settings'}
          onPress={() => go(() => router.navigate('/settings'))}
        />
      </View>
      <Sheet
        visible={!!toDelete}
        title="Apagar esta conversa?"
        message={toDelete?.title ?? undefined}
        onClose={() => setToDelete(null)}
        options={[
          {
            label: 'Apagar conversa',
            destructive: true,
            onPress: async () => {
              if (!toDelete) return;
              const wasOpen = pathname === `/chat/${toDelete.id}`;
              await deleteConversation(db, toDelete.id);
              bumpData();
              if (wasOpen) router.navigate('/chat');
            },
          },
        ]}
      />
    </View>
  );
}
