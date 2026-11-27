import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { parseCitations } from '@/domain/chat';
import { formatNoteStamp } from '@/lib/time';
import { radius, space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export type NoteMeta = Record<string, { title: string; createdAt: string } | null>;

export function UserBubble({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        alignSelf: 'flex-end',
        maxWidth: '85%',
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
        borderRadius: radius.md + 6,
        backgroundColor: colors.surface,
      }}
    >
      <Text selectable style={[type.body, { color: colors.text }]}>
        {text}
      </Text>
    </View>
  );
}

/** Resposta do assistente: texto corrido; [[note:id]] vira uma citação tocável que abre a nota. */
export function AssistantText({ text, notes }: { text: string; notes: NoteMeta }) {
  const { colors } = useTheme();
  const segments = parseCitations(text);
  return (
    <Text selectable style={[type.body, { color: colors.text }]}>
      {segments.map((s, i) => {
        if (s.type === 'text') return s.text;
        const meta = notes[s.noteId];
        if (!meta) return null; // id inexistente ou ainda carregando: não mostra
        return (
          <Text
            key={i}
            onPress={() => router.push({ pathname: '/note/[id]', params: { id: s.noteId } })}
            accessibilityRole="link"
            accessibilityLabel={`Abrir nota ${meta.title}, de ${formatNoteStamp(meta.createdAt)}`}
            style={[type.small, { color: colors.textMuted, backgroundColor: colors.surface }]}
          >
            {'  '}
            <MaterialIcons name="sticky-note-2" size={13} color={colors.textMuted} /> {formatNoteStamp(meta.createdAt)} · {meta.title}
            {'  '}
          </Text>
        );
      })}
    </Text>
  );
}
