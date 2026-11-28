import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, SectionList, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { toast } from 'sonner-native';

import { useApp } from '@/core/AppContext';
import { storeRecording } from '@/core/audioFiles';
import { useVoiceCapture } from '@/core/useVoiceCapture';
import { createNote, listNotes } from '@/domain/notes';
import { NOTE_KINDS, type Note, type NoteKind } from '@/domain/types';
import { groupByDay } from '@/lib/groupByDay';
import { newId } from '@/lib/id';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';
import { EmptyState } from '@/ui/EmptyState';
import { IconButton } from '@/ui/IconButton';
import { NoteRow } from '@/ui/NoteRow';
import { QueueBanner } from '@/ui/QueueBanner';
import { VoiceComposer } from '@/ui/VoiceComposer';

const KIND_LABEL: Record<NoteKind, string> = { task: 'Tarefas', reminder: 'Lembretes', idea: 'Ideias', log: 'Registros', other: 'Outras' };

export default function NotesScreen() {
  const { db, processor, queueStatus, dataVersion, bumpData, kickQueue } = useApp();
  const { colors } = useTheme();
  const navigation = useNavigation();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<NoteKind | undefined>();
  const [refreshing, setRefreshing] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <IconButton
          name={searchOpen ? 'close' : 'search'}
          label={searchOpen ? 'Fechar busca' : 'Buscar notas'}
          onPress={() => {
            if (searchOpen) {
              setSearch('');
              setKind(undefined);
            }
            setSearchOpen(!searchOpen);
          }}
          style={{ marginRight: space.sm }}
        />
      ),
    });
  }, [navigation, searchOpen]);

  const load = useCallback(async () => {
    setNotes(await listNotes(db, { search, kind }));
  }, [db, search, kind]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load, dataVersion]), // eslint-disable-line react-hooks/exhaustive-deps
  );

  const sections = useMemo(() => groupByDay(notes ?? []), [notes]);

  /** Depois de salvar: avisa se a nota vai esperar (sem rede ou sem chave). */
  const afterSave = (what: 'voz' | 'texto') => {
    bumpData();
    kickQueue();
    const later = what === 'voz' ? 'Vai ser transcrita' : 'Vai ser organizada';
    if (queueStatus.paused === 'network') toast('Nota salva', { description: `${later} quando a internet voltar.` });
    else if (queueStatus.paused === 'unreachable') toast('Nota salva', { description: `${later} assim que a OpenAI responder.` });
    else if (queueStatus.paused) toast('Nota salva', { description: `${later} quando a chave da OpenAI estiver configurada.` });
  };

  const addTextNote = async (text: string) => {
    const n = await createNote(db, { source: 'text', text });
    await processor.submitNote(n.id);
    afterSave('texto');
  };

  const addVoiceNote = async (r: { uri: string; durationMs: number }) => {
    const audioPath = await storeRecording(r.uri, newId());
    const n = await createNote(db, { source: 'voice', audioPath, audioDurationMs: r.durationMs });
    await processor.submitNote(n.id);
    afterSave('voz');
  };
  const capture = useVoiceCapture(addVoiceNote);

  // Atalho do ícone "Nova nota de voz": memento:///?record=1 inicia a gravação já travada.
  const { record } = useLocalSearchParams<{ record?: string }>();
  const { dispatch: captureDispatch } = capture;
  useEffect(() => {
    if (record === '1') {
      captureDispatch({ type: 'startLocked' });
      router.setParams({ record: undefined });
    }
  }, [record, captureDispatch]);

  const retry = async (id: string) => {
    await processor.retryNote(id);
    bumpData();
    kickQueue();
  };

  /** Puxar para atualizar: tenta processar a fila agora e recarrega a lista. */
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await kickQueue();
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const filtering = !!search.trim() || !!kind;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      {searchOpen ? (
        <View style={{ gap: space.sm, paddingBottom: space.sm }}>
          <TextInput
            autoFocus
            value={search}
            onChangeText={setSearch}
            placeholder="Buscar nas notas"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Buscar nas notas"
            style={[
              type.body,
              {
                marginHorizontal: space.lg,
                paddingHorizontal: space.lg,
                paddingVertical: space.sm,
                borderRadius: 999,
                backgroundColor: colors.surface,
                color: colors.text,
              },
            ]}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }}
          >
            {NOTE_KINDS.map((k) => {
              const active = kind === k;
              return (
                <Pressable
                  key={k}
                  onPress={() => setKind(active ? undefined : k)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={{
                    paddingHorizontal: space.md,
                    paddingVertical: 6,
                    borderRadius: 999,
                    backgroundColor: active ? colors.accent : colors.surface,
                  }}
                >
                  <Text style={[type.small, { color: active ? colors.accentText : colors.text }]}>{KIND_LABEL[k]}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
      <QueueBanner status={queueStatus} />
      <SectionList
        sections={sections}
        keyExtractor={(n) => n.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.text]} progressBackgroundColor={colors.surface} />
        }
        ListEmptyComponent={
          notes === null ? undefined : filtering ? (
            <EmptyState title="Nada encontrado" body="Tente outra palavra ou remova o filtro." />
          ) : (
            <EmptyState title="Nenhuma nota ainda" body="Segure o microfone para gravar, ou escreva abaixo." />
          )
        }
        renderSectionHeader={({ section }) => (
          <Text
            style={[
              type.section,
              {
                color: colors.textMuted,
                paddingHorizontal: space.lg,
                paddingTop: space.lg,
                paddingBottom: space.xs,
                backgroundColor: colors.bg,
              },
            ]}
          >
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => (
          <NoteRow
            note={item}
            paused={queueStatus.paused}
            onPress={() => router.push({ pathname: '/note/[id]', params: { id: item.id } })}
            onRetry={() => retry(item.id)}
          />
        )}
      />
      <VoiceComposer onSendText={addTextNote} onRecorded={addVoiceNote} capture={capture} />
    </KeyboardAvoidingView>
  );
}
