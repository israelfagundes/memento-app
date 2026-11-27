import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { toast } from 'sonner-native';

import { useApp } from '@/core/AppContext';
import { deleteAudio } from '@/core/audioFiles';
import { pickDateTime } from '@/core/pickDateTime';
import { deleteAction, deleteDate, deleteNote, getNote, setActionDone, updateAction, updateDate, updateNoteText } from '@/domain/notes';
import type { NoteAction, NoteDate, NoteDetail } from '@/domain/types';
import { noteStatusLabel } from '@/lib/noteStatus';
import { formatNoteStamp } from '@/lib/time';
import { radius, space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';
import { ActionItem } from '@/ui/ActionItem';
import { AudioPlayer } from '@/ui/AudioPlayer';
import { DateChip } from '@/ui/DateChip';
import { IconButton } from '@/ui/IconButton';
import { Sheet, type SheetOption } from '@/ui/Sheet';

type SheetState = { title?: string; message?: string; options: SheetOption[] } | null;

export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { db, processor, dataVersion, bumpData, kickQueue, queueStatus } = useApp();
  const { colors } = useTheme();
  const navigation = useNavigation();
  const [note, setNote] = useState<NoteDetail | null | undefined>(undefined);
  const [editing, setEditing] = useState<string | null>(null);
  const [editingAction, setEditingAction] = useState<{ id: string; text: string } | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);

  const load = useCallback(async () => setNote(await getNote(db, id)), [db, id]);
  useEffect(() => {
    let alive = true;
    getNote(db, id).then((n) => alive && setNote(n));
    return () => {
      alive = false;
    };
  }, [db, id, dataVersion]);

  const changed = useCallback(async () => {
    await load();
    bumpData();
  }, [load, bumpData]);

  const confirmDelete = useCallback(() => {
    setSheet({
      title: 'Apagar esta nota?',
      message: 'O texto, o áudio e as datas e ações extraídas serão apagados. Não dá para desfazer.',
      options: [
        {
          label: 'Apagar nota',
          destructive: true,
          onPress: async () => {
            const { audioPath } = await deleteNote(db, id);
            deleteAudio(audioPath);
            bumpData();
            router.back();
            toast('Nota apagada');
          },
        },
      ],
    });
  }, [db, id, bumpData]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: note?.title ?? '',
      headerRight: () => (
        <IconButton
          name="more-vert"
          label="Mais opções"
          onPress={() => setSheet({ options: [{ label: 'Apagar nota', destructive: true, onPress: confirmDelete }] })}
        />
      ),
    });
  }, [navigation, note?.title, confirmDelete]);

  if (note === undefined) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  if (note === null)
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.xxl }}>
        <Text style={[type.body, { color: colors.textMuted }]}>Esta nota não existe mais.</Text>
      </View>
    );

  const processing = note.status === 'pending' || note.status === 'processing';
  const statusLabel = noteStatusLabel(note, queueStatus.paused);
  const waiting = statusLabel?.kind === 'waiting';

  const saveText = async () => {
    if (editing === null) return;
    const text = editing.trim();
    setEditing(null);
    if (!text || text === note.text) return;
    await updateNoteText(db, note.id, text);
    await processor.resubmitAfterEdit(note.id);
    kickQueue();
    await changed();
  };

  const editDate = async (d: NoteDate) => {
    const r = await pickDateTime(d.date, d.time);
    if (!r) return;
    await updateDate(db, d.id, r);
    await changed();
  };

  const dateMenu = (d: NoteDate) =>
    setSheet({ options: [{ label: 'Remover data', destructive: true, onPress: async () => (await deleteDate(db, d.id), changed()) }] });

  const actionMenu = (a: NoteAction) =>
    setSheet({
      title: a.text,
      options: [
        { label: 'Editar', onPress: () => setEditingAction({ id: a.id, text: a.text }) },
        { label: 'Remover ação', destructive: true, onPress: async () => (await deleteAction(db, a.id), changed()) },
      ],
    });

  const saveAction = async () => {
    if (!editingAction) return;
    const t = editingAction.text.trim();
    setEditingAction(null);
    if (t) {
      await updateAction(db, editingAction.id, { text: t });
      await changed();
    }
  };

  const section = (label: string) => (
    <Text style={[type.section, { color: colors.textMuted, marginTop: space.xl, marginBottom: space.sm }]}>{label}</Text>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAwareScrollView
        bottomOffset={space.xl}
        contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl * 2 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[type.small, { color: colors.textMuted, marginBottom: space.md }]}>
          {formatNoteStamp(note.createdAt)} · {note.source === 'voice' ? 'nota de voz' : 'nota escrita'}
        </Text>

        {note.audioPath ? <AudioPlayer uri={note.audioPath} fallbackDurationMs={note.audioDurationMs} /> : null}

        {editing !== null ? (
          <View style={{ marginTop: space.lg, gap: space.sm }}>
            <TextInput
              autoFocus
              multiline
              value={editing}
              onChangeText={setEditing}
              accessibilityLabel="Texto da nota"
              style={[
                type.body,
                {
                  color: colors.text,
                  padding: space.md,
                  borderRadius: radius.md,
                  backgroundColor: colors.surface,
                  minHeight: 120,
                  textAlignVertical: 'top',
                },
              ]}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
              <TextButton label="Cancelar" onPress={() => setEditing(null)} />
              <TextButton label="Salvar" strong onPress={saveText} />
            </View>
          </View>
        ) : (
          <Pressable
            onPress={() => setEditing(note.text)}
            accessibilityRole="button"
            accessibilityHint="Toque para editar o texto"
            style={{ marginTop: space.lg }}
          >
            <Text style={[type.body, { color: note.text ? colors.text : colors.textMuted }]}>
              {note.text || (waiting ? statusLabel.text : processing ? 'Transcrevendo…' : 'Sem texto.')}
            </Text>
          </Pressable>
        )}

        {note.status === 'failed' ? (
          <Pressable
            onPress={async () => {
              await processor.retryNote(note.id);
              kickQueue();
              await changed();
            }}
            style={{ marginTop: space.lg }}
          >
            <Text style={[type.small, { color: colors.danger }]}>Não foi possível processar esta nota. Toque para tentar de novo.</Text>
          </Pressable>
        ) : null}

        {processing ? (
          <View style={{ marginTop: space.xl, gap: space.sm }}>
            <Text style={[type.small, { color: colors.textMuted }]}>
              {waiting ? 'Datas e ações aparecem aqui depois que a nota for processada.' : 'Organizando datas e ações…'}
            </Text>
            <View style={{ height: 14, width: '60%', borderRadius: 7, backgroundColor: colors.surface }} />
            <View style={{ height: 14, width: '40%', borderRadius: 7, backgroundColor: colors.surface }} />
          </View>
        ) : (
          <>
            {note.dates.length ? (
              <>
                {section('Datas')}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {note.dates.map((d) => (
                    <DateChip key={d.id} date={d} onPress={() => editDate(d)} onLongPress={() => dateMenu(d)} />
                  ))}
                </View>
              </>
            ) : null}
            {note.actions.length ? (
              <>
                {section('Ações')}
                {note.actions.map((a) =>
                  editingAction?.id === a.id ? (
                    <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      <TextInput
                        autoFocus
                        value={editingAction.text}
                        onChangeText={(t) => setEditingAction({ id: a.id, text: t })}
                        onSubmitEditing={saveAction}
                        accessibilityLabel="Texto da ação"
                        style={[
                          type.body,
                          {
                            flex: 1,
                            color: colors.text,
                            paddingHorizontal: space.md,
                            paddingVertical: space.sm,
                            borderRadius: radius.sm,
                            backgroundColor: colors.surface,
                          },
                        ]}
                      />
                      <TextButton label="Salvar" strong onPress={saveAction} />
                    </View>
                  ) : (
                    <ActionItem
                      key={a.id}
                      action={a}
                      onToggle={async () => (await setActionDone(db, a.id, !a.done), changed())}
                      onLongPress={() => actionMenu(a)}
                    />
                  ),
                )}
              </>
            ) : null}
            {note.people.length ? (
              <>
                {section('Pessoas')}
                <Text style={[type.body, { color: colors.text }]}>{note.people.join(', ')}</Text>
              </>
            ) : null}
          </>
        )}
      </KeyboardAwareScrollView>
      <Sheet
        visible={!!sheet}
        title={sheet?.title}
        message={sheet?.message}
        options={sheet?.options ?? []}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

function TextButton({ label, onPress, strong }: { label: string; onPress: () => void; strong?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      hitSlop={8}
      style={({ pressed }) => ({
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        borderRadius: 999,
        backgroundColor: strong ? colors.accent : 'transparent',
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={[type.bodyStrong, { color: strong ? colors.accentText : colors.text }]}>{label}</Text>
    </Pressable>
  );
}
