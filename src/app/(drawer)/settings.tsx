import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { toast } from 'sonner-native';

import { DEFAULT_CHAT_MODEL } from '@/ai/openai/index';
import { useApp } from '@/core/AppContext';
import { deleteAudio } from '@/core/audioFiles';
import { exportBackup, importBackup } from '@/core/backupIO';
import * as settings from '@/core/settings';
import { clearAudioBefore, createNote } from '@/domain/notes';
import { addDays, localDate, nowIso } from '@/lib/time';
import { radius, space, type } from '@/theme/tokens';
import { useTheme, type ThemePref } from '@/theme/useTheme';
import { Sheet, type SheetOption } from '@/ui/Sheet';

const REASON: Record<string, string> = {
  auth: 'Chave recusada pela OpenAI.',
  network: 'Sem conexão para testar.',
  timeout: 'A OpenAI não respondeu a tempo. Tente de novo.',
  rate_limit: 'Limite de uso atingido; a chave parece válida.',
  server: 'A OpenAI não respondeu. Tente de novo.',
  bad_response: 'Resposta inesperada da OpenAI.',
};

export default function SettingsScreen() {
  const { db, processor, refreshAi, bumpData, kickQueue, themePref, setThemePref } = useApp();
  const { colors } = useTheme();
  const [hasKey, setHasKey] = useState(false);
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ title?: string; message?: string; options: SheetOption[] } | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([settings.getApiKey(), settings.getChatModel()]).then(([k, m]) => {
      if (!alive) return;
      setHasKey(!!k);
      setModel(m);
    });
    return () => {
      alive = false;
    };
  }, []);

  const withBusy = (label: string, fn: () => Promise<void>) => async () => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toast.error('Algo deu errado', { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  const testKey = withBusy('test', async () => {
    const k = key.trim() || (await settings.getApiKey()) || '';
    if (!k) {
      toast('Cole uma chave para testar');
      return;
    }
    const id = toast.loading('Testando a chave…');
    const r = await settings.testApiKey(k);
    if (r.ok) toast.success('Chave válida', { id, description: 'A OpenAI aceitou a chave.' });
    else toast.error('A chave não funcionou', { id, description: REASON[r.reason] });
  });

  const saveKey = withBusy('save', async () => {
    if (!key.trim()) {
      toast('Cole a chave antes de salvar');
      return;
    }
    await settings.setApiKey(key);
    setKey('');
    setHasKey(true);
    await refreshAi();
    kickQueue();
    toast.success('Chave salva', { description: 'As notas pendentes vão ser processadas agora.' });
  });

  const removeKey = withBusy('remove', async () => {
    await settings.setApiKey(null);
    setHasKey(false);
    await refreshAi();
    toast('Chave removida');
  });

  const saveModel = async () => {
    await settings.setChatModel(model);
    if (!model.trim()) setModel(DEFAULT_CHAT_MODEL);
    await refreshAi();
  };

  const clearAudio = (days: number) => async () => {
    const before = addDays(localDate(nowIso()), -days);
    const paths = await clearAudioBefore(db, before);
    paths.forEach(deleteAudio);
    bumpData();
    if (paths.length)
      toast.success(`${paths.length} ${paths.length === 1 ? 'áudio apagado' : 'áudios apagados'}`, {
        description: 'O texto das notas foi mantido.',
      });
    else toast(`Nenhum áudio com mais de ${days} dias`);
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
        {section('Chave da OpenAI')}
        <Text style={[type.small, { color: colors.textMuted, marginBottom: space.sm }]}>
          {hasKey
            ? 'Uma chave está salva neste aparelho. Cole outra para substituir.'
            : 'Necessária para transcrever, organizar e conversar com as notas. Fica só neste aparelho.'}
        </Text>
        <TextInput
          value={key}
          onChangeText={setKey}
          placeholder={hasKey ? '••••••••••••' : 'sk-...'}
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Chave da OpenAI"
          style={[inputStyle(colors), type.body]}
        />
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
          <Btn label="Testar" onPress={testKey} loading={busy === 'test'} />
          <Btn label="Salvar" onPress={saveKey} loading={busy === 'save'} strong />
          {hasKey ? <Btn label="Remover" onPress={removeKey} loading={busy === 'remove'} /> : null}
        </View>

        {section('Modelo do chat')}
        <TextInput
          value={model}
          onChangeText={setModel}
          onEndEditing={saveModel}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Modelo do chat"
          style={[inputStyle(colors), type.body]}
        />
        <Text style={[type.small, { color: colors.textMuted, marginTop: space.xs }]}>Padrão: {DEFAULT_CHAT_MODEL}</Text>

        {section('Tema')}
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {(['system', 'light', 'dark'] as ThemePref[]).map((p) => (
            <Pressable
              key={p}
              onPress={() => setThemePref(p)}
              accessibilityRole="button"
              accessibilityState={{ selected: themePref === p }}
              style={{
                paddingHorizontal: space.lg,
                paddingVertical: space.sm,
                borderRadius: 999,
                backgroundColor: themePref === p ? colors.accent : colors.surface,
              }}
            >
              <Text style={[type.body, { color: themePref === p ? colors.accentText : colors.text }]}>
                {p === 'system' ? 'Sistema' : p === 'light' ? 'Claro' : 'Escuro'}
              </Text>
            </Pressable>
          ))}
        </View>

        {section('Backup')}
        <Text style={[type.small, { color: colors.textMuted, marginBottom: space.sm }]}>
          Gera um .zip com as notas e os áudios. A chave da OpenAI não vai no backup.
        </Text>
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Btn label="Exportar backup" onPress={withBusy('export', exportBackup)} loading={busy === 'export'} />
          <Btn
            label="Importar backup"
            loading={busy === 'import'}
            onPress={() =>
              setSheet({
                title: 'Importar backup?',
                message: 'Todas as notas, conversas e áudios deste aparelho serão substituídos pelos do backup.',
                options: [
                  {
                    label: 'Escolher arquivo e substituir',
                    destructive: true,
                    onPress: withBusy('import', async () => {
                      if (await importBackup(processor)) {
                        bumpData();
                        kickQueue();
                        toast.success('Backup importado', { description: 'Suas notas e conversas foram restauradas.' });
                      }
                    }),
                  },
                ],
              })
            }
          />
        </View>

        {section('Armazenamento')}
        <Btn
          label="Apagar áudios antigos"
          onPress={() =>
            setSheet({
              title: 'Apagar áudios com mais de…',
              message: 'O texto das notas é mantido; só o arquivo de áudio é apagado.',
              options: [30, 90, 180].map((d) => ({ label: `${d} dias`, destructive: true, onPress: clearAudio(d) })),
            })
          }
        />

        {__DEV__ ? (
          <>
            {section('Desenvolvimento')}
            <Btn
              label="Criar nota de teste (3 dias atrás)"
              onPress={withBusy('dev', async () => {
                const n = await createNote(db, { source: 'text', text: 'sexta preciso levar o carro na revisão', now: threeDaysAgo() });
                await processor.submitNote(n.id);
                kickQueue();
                bumpData();
                toast.success('Nota de teste criada');
              })}
            />
          </>
        ) : null}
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

/** Só para o botão de desenvolvimento: simula uma nota gravada 3 dias atrás. */
function threeDaysAgo(): Date {
  return new Date(Date.now() - 3 * 86_400_000);
}

const inputStyle = (colors: { surface: string; text: string }) => ({
  paddingHorizontal: space.lg,
  paddingVertical: space.md,
  borderRadius: radius.md,
  backgroundColor: colors.surface,
  color: colors.text,
});

function Btn({ label, onPress, strong, loading }: { label: string; onPress: () => void; strong?: boolean; loading?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityState={{ busy: !!loading }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        alignSelf: 'flex-start',
        paddingHorizontal: space.lg,
        paddingVertical: space.sm + 2,
        borderRadius: 999,
        backgroundColor: strong ? colors.accent : colors.surface,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {loading ? <ActivityIndicator size="small" color={strong ? colors.accentText : colors.text} /> : null}
      <Text style={[type.bodyStrong, { color: strong ? colors.accentText : colors.text }]}>{label}</Text>
    </Pressable>
  );
}
