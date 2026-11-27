import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { AiError } from '@/ai/ports';
import { useApp } from '@/core/AppContext';
import { deleteAudio } from '@/core/audioFiles';
import { useVoiceCapture } from '@/core/useVoiceCapture';
import { getMessages, sendMessage, type Message } from '@/domain/chat';
import { getNote } from '@/domain/notes';
import { cancelProposal, confirmProposal, listProposals, type Proposal } from '@/domain/proposals';
import { space, type } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { AssistantText, UserBubble, type NoteMeta } from './ChatMessage';
import { EmptyState } from './EmptyState';
import { ProposalCard } from './ProposalCard';
import { VoiceComposer } from './VoiceComposer';

const SUGGESTIONS = ['O que eu preciso fazer hoje?', 'Resume minha semana', 'O que anotei ontem?'];

type Item =
  | { kind: 'msg'; message: Message; proposals: Proposal[] }
  | { kind: 'stream'; userText: string; text: string; status: string | null; proposals: Proposal[] };

const ERROR_TEXT: Record<string, string> = {
  auth: 'A chave da OpenAI foi recusada. Confira em Configurações.',
  network: 'Sem conexão. Tente de novo quando a rede voltar.',
  timeout: 'A OpenAI demorou demais para responder. Tente de novo.',
  rate_limit: 'Limite de uso da OpenAI atingido. Tente em instantes.',
};

export function ChatScreen({ conversationId: initialId }: { conversationId: string | null }) {
  const { db, ai, processor, bumpData, kickQueue } = useApp();
  const { colors } = useTheme();
  const [conversationId, setConversationId] = useState(initialId);
  const [items, setItems] = useState<Item[]>([]);
  const [notes, setNotes] = useState<NoteMeta>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; retry: string } | null>(null);
  const listRef = useRef<FlatList<Item>>(null);

  const loadNoteMeta = useCallback(
    async (texts: string[]) => {
      const ids = new Set<string>();
      for (const t of texts) for (const m of t.matchAll(/\[\[note:([A-Za-z0-9-]+)\]\]/g)) ids.add(m[1]);
      const entries = await Promise.all(
        [...ids].map(async (id) => {
          const n = await getNote(db, id);
          return [id, n ? { title: n.title ?? 'Nota', createdAt: n.createdAt } : null] as const;
        }),
      );
      setNotes((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
    },
    [db],
  );

  const fetchItems = useCallback(
    async (id: string): Promise<Item[]> => {
      const msgs = await getMessages(db, id);
      return Promise.all(
        msgs.map(async (m) => ({
          kind: 'msg' as const,
          message: m,
          proposals: m.role === 'assistant' ? await listProposals(db, m.id) : [],
        })),
      );
    },
    [db],
  );

  const apply = useCallback(
    (next: Item[]) => {
      setItems(next);
      loadNoteMeta(next.flatMap((i) => (i.kind === 'msg' && i.message.role === 'assistant' ? [i.message.content] : [])));
    },
    [loadNoteMeta],
  );

  const reload = useCallback(async (id: string) => apply(await fetchItems(id)), [apply, fetchItems]);

  useEffect(() => {
    if (!initialId) return;
    let alive = true;
    fetchItems(initialId).then((next) => {
      if (alive) apply(next);
    });
    return () => {
      alive = false;
    };
  }, [initialId, fetchItems, apply]);

  const send = async (text: string) => {
    if (!ai) {
      setError({ text: 'Configure sua chave da OpenAI em Configurações para conversar com as notas.', retry: '' });
      return;
    }
    setError(null);
    setBusy(true);
    let convId = conversationId;
    const stream: Extract<Item, { kind: 'stream' }> = { kind: 'stream', userText: text, text: '', status: null, proposals: [] };
    const push = () => setItems((prev) => [...prev.filter((i) => i.kind !== 'stream'), { ...stream, proposals: [...stream.proposals] }]);
    push();
    try {
      for await (const ev of sendMessage({ db, llm: ai.llm, embedder: ai.embedder, processor }, { conversationId: convId, text })) {
        if (ev.type === 'conversation') {
          convId = ev.conversationId;
          setConversationId(convId);
        } else if (ev.type === 'delta') {
          stream.text += ev.text;
          stream.status = null;
        } else if (ev.type === 'status') stream.status = ev.text;
        else if (ev.type === 'proposal') stream.proposals.push(ev.proposal);
        if (ev.type !== 'done' && ev.type !== 'conversation') push();
      }
      if (convId) await reload(convId);
      bumpData();
      if (!initialId && convId) router.replace({ pathname: '/chat/[id]', params: { id: convId } });
    } catch (e) {
      if (convId) await reload(convId);
      const kind = e instanceof AiError ? e.kind : 'server';
      setError({ text: ERROR_TEXT[kind] ?? 'A resposta foi interrompida.', retry: text });
    } finally {
      setBusy(false);
    }
  };

  const capture = useVoiceCapture(async (r) => {
    if (!ai) {
      deleteAudio(r.uri);
      setError({ text: 'Configure sua chave da OpenAI em Configurações.', retry: '' });
      return;
    }
    setBusy(true);
    try {
      const text = await ai.transcriber.transcribe(r.uri);
      if (text) await send(text);
    } catch {
      setError({ text: 'Não consegui transcrever o áudio. Tente de novo.', retry: '' });
    } finally {
      deleteAudio(r.uri); // pergunta por voz nunca vira nota
      setBusy(false);
    }
  });

  const onConfirm = (p: Proposal) => async () => {
    await confirmProposal({ db, processor }, p.id);
    kickQueue();
    bumpData();
    if (conversationId) await reload(conversationId);
  };
  const onCancel = (p: Proposal) => async () => {
    await cancelProposal(db, p.id);
    if (conversationId) await reload(conversationId);
  };

  const renderItem = ({ item }: { item: Item }) => {
    if (item.kind === 'msg') {
      if (item.message.role === 'user') return <UserBubble text={item.message.content} />;
      return (
        <View>
          <AssistantText text={item.message.content} notes={notes} />
          {item.proposals.map((p) => (
            <ProposalCard key={p.id} proposal={p} onConfirm={onConfirm(p)} onCancel={onCancel(p)} />
          ))}
        </View>
      );
    }
    return (
      <View style={{ gap: space.lg }}>
        <UserBubble text={item.userText} />
        <View>
          {item.text ? <AssistantText text={item.text} notes={notes} /> : null}
          {item.status || !item.text ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <ActivityIndicator size="small" color={colors.textMuted} />
              <Text style={[type.small, { color: colors.textMuted }]}>{item.status ?? 'Pensando…'}</Text>
            </View>
          ) : null}
          {item.proposals.map((p) => (
            <ProposalCard key={p.id} proposal={p} onConfirm={async () => {}} onCancel={async () => {}} />
          ))}
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      {items.length === 0 ? (
        <View style={{ flex: 1 }}>
          <EmptyState title="Converse com suas notas" body="Pergunte, peça um resumo ou diga o que já fez." />
          <View style={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.lg }}>
            {SUGGESTIONS.map((s) => (
              <Pressable
                key={s}
                disabled={busy}
                onPress={() => send(s)}
                accessibilityRole="button"
                style={({ pressed }) => ({
                  padding: space.md,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: colors.border,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Text style={[type.body, { color: colors.text }]}>{s}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={items}
          keyExtractor={(i, idx) => (i.kind === 'msg' ? i.message.id : `stream-${idx}`)}
          renderItem={renderItem}
          contentContainerStyle={{ padding: space.lg, gap: space.lg }}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
        />
      )}
      {error ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
            marginHorizontal: space.lg,
            padding: space.md,
            borderRadius: 12,
            backgroundColor: colors.surface,
          }}
        >
          <Text style={[type.small, { color: colors.text, flex: 1 }]}>{error.text}</Text>
          {error.retry ? (
            <Pressable onPress={() => send(error.retry)} accessibilityRole="button" hitSlop={8}>
              <Text style={[type.small, { color: colors.text, fontWeight: '600' }]}>Tentar de novo</Text>
            </Pressable>
          ) : (
            <Pressable onPress={() => router.push('/settings')} accessibilityRole="link" hitSlop={8}>
              <Text style={[type.small, { color: colors.text, fontWeight: '600' }]}>Configurações</Text>
            </Pressable>
          )}
        </View>
      ) : null}
      <VoiceComposer placeholder="Pergunte ou peça algo" onSendText={busy ? () => {} : send} onRecorded={() => {}} capture={capture} />
    </KeyboardAvoidingView>
  );
}
