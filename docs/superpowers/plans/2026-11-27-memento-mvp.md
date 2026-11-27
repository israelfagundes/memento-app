# Memento MVP — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App Android pessoal de notas por voz e texto, com um chat que interage com as notas: um agente com ferramentas de busca híbrida (datas extraídas mais busca vetorial), propostas de alteração confirmadas pelo usuário e citação das notas.

**Architecture:** Expo + expo-router (drawer). O domínio em TypeScript puro (`src/domain`) conversa com o banco por uma interface `SqlDb` e com a IA por portas (`Transcriber`, `Embedder`, `LLM`). No app, a `SqlDb` é o `expo-sqlite`. Nos testes, é o `better-sqlite3` em memória, com fakes das portas. Uma fila persistida (`jobs`) processa cada nota em transcribe → extract → embed. O chat é um loop de function calling: as ferramentas de leitura executam direto, e as de escrita viram propostas (`proposals`) aplicadas só depois da confirmação na UI.

**Tech Stack:** Expo SDK estável mais recente, TypeScript estrito, expo-router, expo-sqlite, expo-audio, expo-file-system, expo-secure-store, expo-network, expo-haptics, expo-sharing, expo-document-picker, expo-crypto, react-native-reanimated, react-native-gesture-handler, jszip, Jest (jest-expo) e better-sqlite3 (dev).

**Spec:** `docs/spec.md`

## Global Constraints

- Uso pessoal, um único usuário. Sem login, sem backend. Todos os dados ficam no aparelho.
- Alvo: Android, via APK. Development build (o Expo Go não serve).
- Interface e textos em pt-BR. Transcrição sempre com `language: "pt"`.
- OpenAI: transcrição `gpt-4o-transcribe`, embeddings `text-embedding-3-small`, chat com o padrão `gpt-4.1-mini` (configurável em Configurações; antes de fixar o padrão, confirme na documentação da OpenAI se é o modelo mini atual).
- Chave da OpenAI só no `expo-secure-store` (chave `openai_api_key`). Nunca em log, no banco ou no backup.
- Áudio: AAC mono, 32 kbps, `.m4a`, em `documentDirectory/audio/<noteId>.m4a`. Gravação máxima de **5 minutos** (300 000 ms).
- `created_at` e `updated_at` em ISO 8601 **com o offset local** (ex.: `2026-11-24T14:32:00-03:00`). Datas extraídas em `YYYY-MM-DD` no fuso local.
- Chunking: até 250 palavras gera 1 chunk. Acima disso, janelas de cerca de 200 palavras com sobreposição de 30, quebrando em fim de frase, com o título prefixado.
- Recuperação: top-k vetorial = 8. Máximo de 12 notas no contexto. As notas vindas do filtro de data têm prioridade.
- Fila: até 5 tentativas, com backoff de `30s * 2^(attempts-1)`. Depois disso, a nota fica `failed`.
- Citações no texto do LLM: `[[note:<id>]]`.
- Chat: **só sobre as notas** (o que estiver fora do escopo é recusado numa frase). No máximo 6 rodadas de ferramentas por mensagem. Ferramentas de escrita nunca executam sem confirmação, e o chat não tem ferramenta de apagar. Na UI, o nome da entrada é "Conversar".
- Visual minimalista neutro (estilo ChatGPT), com claro e escuro seguindo o sistema e override em Configurações.
- Skills de UI nas tasks de tela: `frontend-design`, `expo:expo-design-system`, `expo:expo-animation`, `expo:expo-router`.

## Review Focus

1. **Nota gravada perto da meia-noite.** "Amanhã" dito às 23:50 (-03:00) deve resolver para o dia seguinte **local**, não pelo UTC. Teste na Task 5 (`localDate`) e na Task 7.
2. **Chave da OpenAI ausente ou inválida (401).** A fila pausa sem consumir tentativas, e a UI mostra um aviso com link para Configurações. Teste na Task 7.
3. **Edição do texto enquanto a extração está em andamento.** O resultado da extração feita sobre o texto antigo é descartado. Teste na Task 7.
4. **Áudio sem fala (a transcrição volta vazia).** A nota fica `ready` com o título "Áudio sem fala", sem extração nem embedding, e não entra em loop de tentativas. Teste na Task 7.
5. **JSON do LLM com datas inválidas ou campos faltando** (`2026-02-30`, `kind` desconhecido). A normalização descarta ou corrige, sem quebrar o pipeline. Teste na Task 5.

---

## Estrutura de arquivos

```
app/
  _layout.tsx              Drawer raiz, providers (tema, DB, fila, gesture handler)
  index.tsx                Home: lista de notas e barra de composição
  note/[id].tsx            Detalhe da nota
  chat/index.tsx           Nova conversa
  chat/[id].tsx            Conversa existente
  settings.tsx             Configurações
src/
  lib/id.ts                newId()
  lib/time.ts              nowIso(), localDate(), formatNoteStamp(), weekdayPt()
  db/types.ts              SqlDb, SqlParam
  db/migrations.ts         migrate(db)
  db/expo.ts               openExpoDb(): SqlDb
  db/testing.ts            createTestDb(): SqlDb (better-sqlite3, só nos testes)
  domain/types.ts          Note, NoteDetail, NoteDate, NoteAction, Extraction, ...
  domain/notes.ts          repositório de notas
  domain/extraction.ts     request e normalização da extração
  domain/chunking.ts       chunkNote()
  domain/vector.ts         cosine, encode/decode de embeddings
  domain/queue.ts          createProcessor()
  domain/retrieval.ts      findByDateRange(), vectorSearch(), fuse(), searchNotes()
  domain/chatTools.ts      TOOL_DEFS, serializeNotesForLlm(), runReadTool()
  domain/proposals.ts      createProposal(), confirmProposal(), cancelProposal(), listProposals()
  domain/chat.ts           CHAT_SYSTEM_PROMPT, parseCitations(), conversas, sendMessage()
  domain/backup.ts         packBackup(), unpackBackup()
  domain/micMachine.ts     máquina de estados do gesto do microfone
  ai/ports.ts              Transcriber, Embedder, LLM, ChatMsg, AiError
  ai/fakes.ts              fakes para os testes
  ai/openai/http.ts        openaiFetch(), mapeamento de erros, parseSse()
  ai/openai/index.ts       createOpenAI(apiKey, model): { transcriber, embedder, llm }
  app/AppContext.tsx       contexto com db, processor, ai e settings
  app/useProcessingQueue.ts gatilhos da fila
  app/settings.ts          leitura e escrita da chave, do modelo e do tema
  app/backupIO.ts          exportar e importar via sistema de arquivos
  theme/tokens.ts          cores e tipografia (claro e escuro)
  theme/useTheme.ts
  ui/...                   componentes (ComposerBar, MicButton, NoteRow, CitationCard, ...)
```

---

### Task 1: Scaffold do projeto, tooling e tema

**Files:**
- Create: o projeto Expo na raiz do repo (mantendo `docs/`), `app/_layout.tsx`, `app/index.tsx`, `app/chat/index.tsx`, `app/settings.tsx` (placeholders), `src/theme/tokens.ts`, `src/theme/useTheme.ts`, `src/lib/id.ts`, `jest.config.js`
- Test: `src/theme/tokens.test.ts`

**Interfaces:**
- Produces: `newId(): string` (UUID v4 via `expo-crypto` `randomUUID`; no Jest, mapeado para `node:crypto`). `tokens.light` e `tokens.dark` com as chaves `bg, surface, text, textMuted, border, accent, danger`. `useTheme(): { colors, scheme: 'light'|'dark' }`.

- [ ] **Step 1:** Gerar o template `default` do `create-expo-app@latest` (TypeScript, expo-router) numa pasta temporária fora do repo e copiar o conteúdo para a raiz, sem sobrescrever `docs/` nem `.git/`. Remover as telas de exemplo do template. Em `app.json`: `name: "Memento"`, `slug: "memento"`, `android.package: "com.israel.memento"`, `userInterfaceStyle: "automatic"`.
- [ ] **Step 2:** Instalar com `npx expo install`: `expo-sqlite expo-audio expo-file-system expo-secure-store expo-network expo-haptics expo-sharing expo-document-picker expo-crypto react-native-reanimated react-native-gesture-handler @react-navigation/drawer expo-dev-client`. Instalar com o npm: `jszip`. Dev: `jest-expo jest @types/jest better-sqlite3 @types/better-sqlite3`. `tsconfig` com `"strict": true`.
- [ ] **Step 3:** Escrever `src/theme/tokens.test.ts`:

```ts
import { tokens } from './tokens';
test('light e dark definem as mesmas chaves', () => {
  expect(Object.keys(tokens.dark).sort()).toEqual(Object.keys(tokens.light).sort());
});
test('fundos neutros', () => {
  expect(tokens.light.bg).toBe('#FFFFFF');
  expect(tokens.dark.bg).toBe('#0D0D0D');
});
```

- [ ] **Step 4:** `npx jest src/theme`. Esperado: FAIL (o módulo não existe).
- [ ] **Step 5:** Implementar `tokens.ts` (paleta neutra em escala de cinza; `accent` quase preto ou quase branco, sem cor forte) e `useTheme.ts` (usa `useColorScheme()` e um override vindo do contexto, que fica `null` por enquanto). Carregar a skill `frontend-design` antes de escolher os valores.
- [ ] **Step 6:** `app/_layout.tsx` com `GestureHandlerRootView` e o `Drawer` do `expo-router/drawer`, com as entradas "Notas" (`index`), "Conversar" (`chat/index`) e "Configurações" (`settings`). Telas placeholder.
- [ ] **Step 7:** `npx jest` passa e `npx tsc --noEmit` não mostra erros. `npx expo run:android` abre o app no aparelho ou emulador com o drawer funcionando.
- [ ] **Step 8:** Commit `chore: scaffold expo com drawer, tema e jest`.

---

### Task 2: Banco: abstração, migrações e adapters

**Files:**
- Create: `src/db/types.ts`, `src/db/migrations.ts`, `src/db/expo.ts`, `src/db/testing.ts`
- Test: `src/db/migrations.test.ts`

**Interfaces:**
- Produces:
```ts
type SqlParam = string | number | null | Uint8Array;
interface SqlDb {
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  all<T>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T>(sql: string, params?: SqlParam[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}
migrate(db: SqlDb): Promise<void>
openExpoDb(name?: string): Promise<SqlDb>   // padrão 'memento.db', já migrado, com PRAGMA foreign_keys=ON
createTestDb(): Promise<SqlDb>              // better-sqlite3 ':memory:', migrado
```

- [ ] **Step 1:** Escrever o teste:

```ts
import { createTestDb } from './testing';
import { migrate } from './migrations';
test('cria todas as tabelas e marca user_version=1', async () => {
  const db = await createTestDb();
  const names = (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'")).map(r => r.name);
  for (const t of ['notes','note_dates','note_actions','note_people','chunks','jobs','conversations','messages','proposals'])
    expect(names).toContain(t);
  expect((await db.get<{ user_version: number }>('PRAGMA user_version'))!.user_version).toBe(1);
});
test('migrate é idempotente', async () => {
  const db = await createTestDb();
  await expect(migrate(db)).resolves.toBeUndefined();
});
test('apagar nota apaga filhos (cascade)', async () => {
  const db = await createTestDb();
  await db.run("INSERT INTO notes(id,created_at,updated_at,source,text,status) VALUES('n1','x','x','text','a','ready')");
  await db.run("INSERT INTO note_people(note_id,name) VALUES('n1','Ana')");
  await db.run("DELETE FROM notes WHERE id='n1'");
  expect(await db.all('SELECT * FROM note_people')).toEqual([]);
});
```

- [ ] **Step 2:** `npx jest src/db`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `migrations.ts` com o schema da seção 3 da spec: `ON DELETE CASCADE` em todos os filhos de `notes` e em `messages → conversations`; `chunks.embedding BLOB`; `note_actions.done INTEGER NOT NULL DEFAULT 0`; `messages.cited_note_ids TEXT NOT NULL DEFAULT '[]'`; `jobs(note_id, step)` com UNIQUE; `proposals` com FK para `conversations` (cascade) e `messages`. Índices em `note_dates(date)`, `note_actions(due_date)`, `notes(created_at)`, `jobs(next_run_at)`. A versão vem de `PRAGMA user_version` e a lista de migrações é um array.
- [ ] **Step 4:** Implementar os adapters. `expo.ts` sobre `openDatabaseAsync` (`runAsync`, `getAllAsync`, `getFirstAsync`, `execAsync`, `withExclusiveTransactionAsync`). `testing.ts` sobre `better-sqlite3`, com os métodos síncronos embrulhados em Promise e `Uint8Array` convertido para `Buffer`.
- [ ] **Step 5:** `npx jest src/db`. Esperado: PASS.
- [ ] **Step 6:** Commit `feat(db): schema, migrações e adapters expo/better-sqlite3`.

---

### Task 3: Utilitários de tempo e tipos de domínio

**Files:**
- Create: `src/lib/time.ts`, `src/domain/types.ts`
- Test: `src/lib/time.test.ts`

**Interfaces:**
- Produces:
```ts
nowIso(d?: Date): string                    // ISO com offset local, sem ms: '2026-11-24T14:32:00-03:00'
localDate(iso: string): string              // 'YYYY-MM-DD' no offset contido na string
weekdayPt(dateYmd: string): string          // 'segunda' ... 'domingo'
formatNoteStamp(iso: string): string        // 'terça, 24/11, 14:32'
addDays(ymd: string, n: number): string

type NoteKind = 'task'|'idea'|'reminder'|'log'|'other';
type NoteStatus = 'pending'|'processing'|'ready'|'failed';
interface Note { id: string; createdAt: string; updatedAt: string; source: 'voice'|'text';
  audioPath: string|null; audioDurationMs: number|null; text: string; title: string|null;
  kind: NoteKind|null; status: NoteStatus; error: string|null }
interface NoteDate { id: string; noteId: string; date: string; time: string|null; label: string }
interface NoteAction { id: string; noteId: string; text: string; dueDate: string|null; done: boolean; doneAt: string|null }
interface NoteDetail extends Note { dates: NoteDate[]; actions: NoteAction[]; people: string[] }
interface Extraction { title: string; kind: NoteKind;
  dates: { date: string; time: string|null; label: string }[];
  actions: { text: string; dueDate: string|null }[]; people: string[] }
```

- [ ] **Step 1:** Escrever os testes (rodar com `TZ=America/Sao_Paulo` em `jest.config.js` via `process.env.TZ` no setup):

```ts
test('localDate respeita o offset, não o UTC', () => {
  expect(localDate('2026-11-24T23:50:00-03:00')).toBe('2026-11-24');
});
test('nowIso formata com offset local', () => {
  expect(nowIso(new Date('2026-11-25T02:50:00Z'))).toBe('2026-11-24T23:50:00-03:00');
});
test('formatNoteStamp', () => {
  expect(formatNoteStamp('2026-11-24T14:32:00-03:00')).toBe('terça, 24/11, 14:32');
});
test('addDays cruza mês', () => { expect(addDays('2026-11-30', 1)).toBe('2026-12-01'); });
```

- [ ] **Step 2:** `npx jest src/lib`. Esperado: FAIL.
- [ ] **Step 3:** Implementar sem `Intl` (dias da semana num array fixo em pt-BR, offset via `getTimezoneOffset`). `localDate` lê os 10 primeiros caracteres da string, que já está no fuso local.
- [ ] **Step 4:** `npx jest src/lib`. Esperado: PASS.
- [ ] **Step 5:** Commit `feat: utilitários de tempo pt-BR e tipos de domínio`.

---

### Task 4: Repositório de notas

**Files:**
- Create: `src/domain/notes.ts`
- Test: `src/domain/notes.test.ts`

**Interfaces:**
- Consumes: `SqlDb`, `newId`, `nowIso`, tipos da Task 3.
- Produces:
```ts
createNote(db, input: { source: 'voice'|'text'; text?: string; audioPath?: string; audioDurationMs?: number; now?: Date }): Promise<Note>
  // status 'pending'. NÃO enfileira jobs (quem enfileira é a Task 7).
listNotes(db, opts?: { search?: string; kind?: NoteKind }): Promise<Note[]>   // created_at DESC; search = LIKE em text e title
getNote(db, id): Promise<NoteDetail | null>
updateNoteText(db, id, text: string, now?: Date): Promise<void>               // atualiza text e updated_at
setNoteFields(db, id, fields: Partial<Pick<Note,'title'|'kind'|'status'|'error'|'text'>>): Promise<void>
replaceExtraction(db, noteId, e: Extraction): Promise<void>
setActionDone(db, actionId, done: boolean, now?: Date): Promise<void>
updateAction(db, actionId, patch: { text?: string; dueDate?: string|null }): Promise<void>
deleteAction(db, actionId): Promise<void>
updateDate(db, dateId, patch: { date?: string; time?: string|null }): Promise<void>
deleteDate(db, dateId): Promise<void>
deleteNote(db, id): Promise<{ audioPath: string|null }>                         // quem chama apaga o arquivo
```

- [ ] **Step 1:** Escrever os testes:
  - `createNote` de texto cria uma nota `pending`, com `createdAt === updatedAt` e `source 'text'`.
  - `listNotes` ordena da mais recente para a mais antiga. `{search:'carro'}` encontra pelo texto e pelo título. `{kind:'idea'}` filtra.
  - `getNote` devolve `dates`, `actions` (com `done` booleano) e `people`.
  - `replaceExtraction` **preserva `done`** quando o texto normalizado da ação é igual (trim, minúsculas, sem acentos) e reseta quando a ação muda:
```ts
await replaceExtraction(db, n.id, ext({ actions: [{ text: 'Ligar pro contador', dueDate: null }] }));
const a = (await getNote(db, n.id))!.actions[0];
await setActionDone(db, a.id, true);
await replaceExtraction(db, n.id, ext({ actions: [{ text: 'ligar pro contador ', dueDate: '2026-11-26' }, { text: 'Pagar DAS', dueDate: null }] }));
const acts = (await getNote(db, n.id))!.actions;
expect(acts.find(x => x.text.startsWith('ligar'))!.done).toBe(true);
expect(acts.find(x => x.text === 'Pagar DAS')!.done).toBe(false);
```
  - `replaceExtraction` também grava `title` e `kind` na nota.
  - `deleteNote` devolve o `audioPath` e remove os filhos.
- [ ] **Step 2:** `npx jest src/domain/notes`. Esperado: FAIL.
- [ ] **Step 3:** Implementar. `replaceExtraction` roda numa `transaction`: lê as ações antigas, apaga e reinsere datas, ações e pessoas, e copia `done`/`doneAt` pela chave normalizada.
- [ ] **Step 4:** `npx jest src/domain/notes`. Esperado: PASS.
- [ ] **Step 5:** Commit `feat(domain): repositório de notas`.

---

### Task 5: Portas de IA, cliente OpenAI e extração

**Files:**
- Create: `src/ai/ports.ts`, `src/ai/fakes.ts`, `src/ai/openai/http.ts`, `src/ai/openai/index.ts`, `src/domain/extraction.ts`
- Test: `src/ai/openai/http.test.ts`, `src/ai/openai/index.test.ts`, `src/domain/extraction.test.ts`

**Interfaces:**
- Produces:
```ts
type ChatMsg = { role: 'user'|'assistant'; content: string };
type ToolCall = { id: string; name: string; arguments: string };         // arguments = JSON em string
type LlmMessage =
  | ChatMsg
  | { role: 'assistant'; content: string | null; toolCalls: ToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string };
type ToolDef = { name: string; description: string; parameters: object }; // JSON Schema
type LlmChunk = { type: 'text'; text: string } | { type: 'tool_call'; call: ToolCall }; // tool_call só sai montado e completo
type AiErrorKind = 'auth'|'rate_limit'|'network'|'server'|'bad_response';
class AiError extends Error { constructor(public kind: AiErrorKind, message: string) }
interface Transcriber { transcribe(audioUri: string): Promise<string> }
interface Embedder { embed(texts: string[]): Promise<Float32Array[]> }
interface LLM {
  structured<T>(a: { system: string; messages: ChatMsg[]; schemaName: string; schema: object }): Promise<T>;
  chat(a: { system: string; messages: LlmMessage[]; tools?: ToolDef[] }): AsyncIterable<LlmChunk>; // sempre em streaming
}
createOpenAI(cfg: { apiKey: string; chatModel: string; fetchImpl?: typeof fetch }): { transcriber: Transcriber; embedder: Embedder; llm: LLM }
parseSse(buffer: string): { events: string[]; rest: string }   // payloads de 'data:', sem '[DONE]'
// fakes
fakeTranscriber(map: Record<string,string> | ((uri: string) => Promise<string>)): Transcriber
fakeEmbedder(dim?: number): Embedder        // determinístico: bag-of-words com hash, normalizado
fakeLLM(handlers: { structured?: (a) => unknown | Promise<unknown>; chat?: (a, round: number) => LlmChunk[] }): LLM  // round = 0, 1, 2... por instância
// extraction
EXTRACTION_SCHEMA: object
buildExtractionRequest(text: string, createdAtIso: string): { system: string; messages: ChatMsg[]; schemaName: 'note_extraction'; schema: object }
normalizeExtraction(raw: unknown): Extraction
```

- [ ] **Step 1:** Escrever os testes do http:
  - `parseSse('data: {"a":1}\n\ndata: {"a":2}\n\ndata: [DONE]\n\n')` gera `events = ['{"a":1}','{"a":2}']` e `rest = ''`. Um evento cortado pela metade fica em `rest`.
  - Mapeamento de status: 401 vira `AiError('auth')`, 429 vira `'rate_limit'`, 500 vira `'server'`, e um `fetch` que rejeita vira `'network'`.
- [ ] **Step 2:** Escrever os testes do cliente com um `fetchImpl` mockado:
  - `transcribe('file:///a.m4a')` faz POST em `https://api.openai.com/v1/audio/transcriptions` com `FormData` contendo `model=gpt-4o-transcribe` e `language=pt`, e devolve `json.text.trim()`.
  - `embed(['a','b'])` faz POST em `/v1/embeddings` com `model: 'text-embedding-3-small'` e devolve `Float32Array`s na ordem de `data[i].index`.
  - `structured` envia `response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } }` e devolve o `JSON.parse` do conteúdo. Conteúdo que não é JSON vira `AiError('bad_response')`.
  - `chat` sem tools produz `{type:'text'}` com cada `choices[0].delta.content`, em ordem.
  - `chat` com tools envia `tools: [{ type: 'function', function: { name, description, parameters } }]` e converte `LlmMessage` para o formato da API (`tool_calls` / `role: 'tool'` + `tool_call_id`). Os deltas de `tool_calls` chegam fragmentados por `index` (o primeiro traz `id` e `name`, os seguintes trazem pedaços de `arguments`) e são acumulados. Cada `{type:'tool_call'}` é emitido completo só quando o stream termina (`finish_reason: 'tool_calls'`). Teste com 2 tool calls intercaladas em 5 deltas.
  - Todas as requisições levam o header `Authorization: Bearer <key>`.
- [ ] **Step 3:** Escrever os testes da extração:
```ts
test('prompt inclui data local de criação com dia da semana e fuso', () => {
  const r = buildExtractionRequest('sexta levo o carro', '2026-11-24T14:32:00-03:00');
  expect(r.system).toContain('terça, 2026-11-24 14:32 (-03:00)');
});
test('descarta datas inválidas e corrige kind desconhecido', () => {
  const e = normalizeExtraction({ title: 'x'.repeat(200), kind: 'banana',
    dates: [{ date: '2026-02-30', time: null, label: 'a' }, { date: '2026-11-27', time: '25:00', label: 'sexta' }],
    actions: [{ text: '  ', dueDate: null }, { text: 'Levar carro', dueDate: 'ontem' }], people: ['Ana', 'ana', ''] });
  expect(e.title.length).toBeLessThanOrEqual(60);
  expect(e.kind).toBe('other');
  expect(e.dates).toEqual([{ date: '2026-11-27', time: null, label: 'sexta' }]);
  expect(e.actions).toEqual([{ text: 'Levar carro', dueDate: null }]);
  expect(e.people).toEqual(['Ana']);
});
test('raw não-objeto vira extração vazia com título padrão', () => {
  expect(normalizeExtraction(null)).toEqual({ title: 'Nota', kind: 'other', dates: [], actions: [], people: [] });
});
```
- [ ] **Step 4:** `npx jest src/ai src/domain/extraction`. Esperado: FAIL.
- [ ] **Step 5:** Implementar `http.ts` e `index.ts`. O `chat` usa `fetch` de `expo/fetch` como padrão (suporta `response.body` no React Native), e os testes injetam `fetchImpl`. `transcribe` monta o `FormData` com `{ uri, name: 'audio.m4a', type: 'audio/mp4' }`.
- [ ] **Step 6:** Implementar `extraction.ts`. O system prompt (em pt-BR) instrui: a nota foi criada em `<weekdayPt>, <YYYY-MM-DD HH:mm> (<offset>)`; resolver **todas** as referências relativas para datas absolutas a partir desse momento; "sexta" sem qualificador significa a próxima sexta (ou hoje, se a nota foi feita na própria sexta e o contexto indicar o mesmo dia); título curto e descritivo; ações só para coisas que você precisa fazer; não inventar. O `EXTRACTION_SCHEMA` segue o JSON da spec (§4.2), com `strict` (todos os campos `required`, `null` permitido em `time` e `due_date`). A normalização converte `due_date` (snake) para `dueDate`, deduplica pessoas sem diferenciar maiúsculas e valida as datas de verdade (round-trip com `Date`).
- [ ] **Step 7:** `npx jest src/ai src/domain/extraction`. Esperado: PASS.
- [ ] **Step 8:** Commit `feat(ai): portas, cliente OpenAI e extração estruturada`.

---

### Task 6: Chunking e vetores

**Files:**
- Create: `src/domain/chunking.ts`, `src/domain/vector.ts`
- Test: `src/domain/chunking.test.ts`, `src/domain/vector.test.ts`

**Interfaces:**
- Produces:
```ts
chunkNote(title: string, text: string): string[]   // cada chunk começa com `${title}\n`
cosine(a: Float32Array, b: Float32Array): number
encodeEmbedding(v: Float32Array): Uint8Array
decodeEmbedding(b: Uint8Array): Float32Array
```

- [ ] **Step 1:** Escrever os testes:
  - Um texto de 250 palavras gera 1 chunk, igual a `'T\n' + texto`.
  - Um texto de 700 palavras com frases de cerca de 10 palavras gera de 3 a 5 chunks. Cada um (sem o título) tem até 230 palavras e termina em `.`, `!` ou `?`. A soma de palavras únicas cobre o texto inteiro. Chunks consecutivos compartilham pelo menos 1 frase.
  - Texto vazio gera `[]`.
  - `cosine(v, v) ≈ 1`, `cosine` de vetores ortogonais é 0 e vetor zero dá 0 (sem `NaN`).
  - `decodeEmbedding(encodeEmbedding(v))` é igual a `v`.
- [ ] **Step 2:** `npx jest src/domain/chunking src/domain/vector`. Esperado: FAIL.
- [ ] **Step 3:** Implementar. Separar frases por `/(?<=[.!?])\s+/`. Acumular frases até cerca de 200 palavras e começar o próximo chunk recuando frases até somar pelo menos 30 palavras de sobreposição. Uma frase sozinha com mais de 230 palavras é cortada por palavras.
- [ ] **Step 4:** `npx jest src/domain/chunking src/domain/vector`. Esperado: PASS.
- [ ] **Step 5:** Commit `feat(domain): chunking e similaridade por cosseno`.

---

### Task 7: Fila de processamento

**Files:**
- Create: `src/domain/queue.ts`
- Test: `src/domain/queue.test.ts`

**Interfaces:**
- Consumes: Tasks 2 a 6.
- Produces:
```ts
type Step = 'transcribe'|'extract'|'embed';
interface ProcessorDeps { db: SqlDb; ai: () => { transcriber: Transcriber; embedder: Embedder; llm: LLM } | null; now?: () => Date }
interface RunResult { processed: number; paused: null | 'no_key' | 'auth' | 'network' }
createProcessor(deps: ProcessorDeps): {
  submitNote(noteId: string): Promise<void>;     // voz: transcribe→extract→embed; texto: extract→embed
  resubmitAfterEdit(noteId: string): Promise<void>; // extract→embed (substitui jobs pendentes da nota)
  retryNote(noteId: string): Promise<void>;      // zera attempts, status 'pending'
  runOnce(): Promise<RunResult>;                 // processa os jobs vencidos em ordem até não restar nenhum
}
```

Regras: só um step por nota fica "ativo" (o próximo é criado quando o anterior conclui). Status da nota: `processing` durante o trabalho, `ready` ao fim do `embed`, `failed` com `error` depois de 5 falhas. Embeddings ficam em `chunks` (`DELETE` dos antigos, `INSERT` dos novos).

- [ ] **Step 1:** Escrever os testes com `createTestDb`, os fakes e um `now` controlado:
  - **Caminho feliz, voz:** depois de `submitNote` e `runOnce`, a nota fica `ready`, com `text` transcrito, `title` e `kind` da extração, `note_dates` gravadas e pelo menos 1 chunk; a tabela `jobs` fica vazia.
  - **Texto:** o `transcriber` não é chamado.
  - **Sem chave** (`ai()` retorna `null`): `runOnce()` devolve `{ paused: 'no_key' }` e os jobs continuam intactos.
  - **401:** o `llm.structured` lança `AiError('auth')`, e `runOnce()` devolve `{ paused: 'auth' }` com `attempts` ainda em 0.
  - **Backoff:** falha `server` → `attempts = 1` e `next_run_at = now + 30s`. Um `runOnce` antes disso não chama a IA. Na quinta falha, a nota fica `failed` com `error` preenchido e o job é removido.
  - **`network`:** devolve `{ paused: 'network' }` e incrementa `attempts` (sem bloquear para sempre: segue o mesmo backoff).
  - **Áudio sem fala:** a transcrição volta `'   '` → a nota fica `ready`, com `title 'Áudio sem fala'`, `kind 'other'`, sem chamar `llm` nem `embedder`.
  - **Corrida de edição:** um `llm.structured` fake chama `updateNoteText(db, id, 'texto novo')` e `resubmitAfterEdit(id)` antes de retornar → a extração antiga **não** é gravada (não aparece nenhuma `note_date` do texto antigo), e o próximo `runOnce` processa o texto novo.
  - **`retryNote`** numa nota `failed` reenfileira a partir do primeiro step que falta (`transcribe` se o `text` estiver vazio e a fonte for voz; senão `extract`).
- [ ] **Step 2:** `npx jest src/domain/queue`. Esperado: FAIL.
- [ ] **Step 3:** Implementar. Proteção contra a corrida: guardar o `updated_at` lido antes da chamada à IA e só aplicar o resultado se `updated_at` não tiver mudado; senão, descartar. Backoff: `next_run_at = now + 30_000 * 2^(attempts-1)`. Um `running` interno impede `runOnce` concorrente (a segunda chamada devolve `{ processed: 0, paused: null }`).
- [ ] **Step 4:** `npx jest src/domain/queue`. Esperado: PASS.
- [ ] **Step 5:** Commit `feat(domain): fila offline de processamento de notas`.

---

### Task 8: Busca híbrida (`buscar_notas`)

**Files:**
- Create: `src/domain/retrieval.ts`
- Test: `src/domain/retrieval.test.ts`

**Interfaces:**
- Consumes: `SqlDb`, `Embedder`, `getNote`, `decodeEmbedding`, `cosine`, `fuse`.
- Produces:
```ts
interface SearchParams { query?: string; from?: string; to?: string; dateField?: 'mentioned'|'created'; includeDone?: boolean; limit?: number }
findByDateRange(db: SqlDb, p: { from: string; to: string; dateField: 'mentioned'|'created'; includeDone: boolean }): Promise<string[]>  // ids, data ASC
vectorSearch(db: SqlDb, query: Float32Array, k?: number): Promise<{ noteId: string; score: number }[]>  // k=8, 1 por nota (melhor chunk)
fuse(dateIds: string[], hits: { noteId: string; score: number }[], limit?: number): string[]           // limit=12
searchNotes(d: { db: SqlDb; embedder: Embedder }, p: SearchParams): Promise<NoteDetail[]>
```

- [ ] **Step 1:** Escrever os testes:
  - `findByDateRange` com `mentioned`: encontra a nota com `note_dates.date` no intervalo **e** a nota com `note_actions.due_date` no intervalo; ignora a nota cuja única ação no intervalo está `done` quando `includeDone=false`, e a inclui quando é `true`. Com `created`: usa `substr(created_at,1,10)` no intervalo.
  - `vectorSearch` devolve no máximo k itens, sem `noteId` repetido, ordenados por score decrescente.
  - `fuse(['a','b'], [{noteId:'b',score:.9},{noteId:'c',score:.8}])` resulta em `['a','b','c']`. Com 20 ids de data, o resultado tem tamanho 12.
  - `searchNotes` só com período não chama o `embedder`. Só com `query`, não filtra por data. Sem `query` e sem período, devolve as 12 notas mais recentes.
  - Se `from` vier sem `to`, `to = from`. Uma data inválida em `from` ou `to` é ignorada, como se não houvesse período.
  - **Cenário de aceite 2 da spec:** uma nota criada em `2026-11-24T10:00:00-03:00` com a data extraída `2026-11-27`, e `searchNotes({ from:'2026-11-27', to:'2026-11-27' })` → essa nota está no resultado.
- [ ] **Step 2:** `npx jest src/domain/retrieval`. Esperado: FAIL.
- [ ] **Step 3:** Implementar. `dateField` padrão `'mentioned'`, `includeDone` padrão `false`.
- [ ] **Step 4:** `npx jest src/domain/retrieval`. Esperado: PASS.
- [ ] **Step 5:** Commit `feat(domain): busca híbrida por data e vetor`.

---

### Task 9: Agente do chat: ferramentas, propostas, citações e conversas

**Files:**
- Create: `src/domain/chatTools.ts` (definições e execução das ferramentas), `src/domain/proposals.ts`, `src/domain/chat.ts` (loop, prompt, conversas, citações)
- Test: `src/domain/chatTools.test.ts`, `src/domain/proposals.test.ts`, `src/domain/chat.test.ts`

**Interfaces:**
- Consumes: `searchNotes` (Task 8), `getNote`, `createNote`, `setActionDone`, `updateNoteText`, `updateDate` (Task 4), `processor.submitNote` / `resubmitAfterEdit` (Task 7), `formatNoteStamp` (Task 3), `LLM.chat` (Task 5).
- Produces:
```ts
// chatTools.ts
TOOL_DEFS: ToolDef[]   // buscar_notas, ver_nota, criar_nota, marcar_acao, editar_nota, editar_data (params em pt, snake_case)
WRITE_TOOLS: Set<string>   // os 4 de escrita
serializeNotesForLlm(notes: NoteDetail[], now: Date): string
runReadTool(d: { db; embedder; now: Date }, call: ToolCall): Promise<{ content: string; noteIds: string[] }>
// proposals.ts
type ProposalTool = 'criar_nota'|'marcar_acao'|'editar_nota'|'editar_data';
interface Proposal { id: string; messageId: string; conversationId: string; tool: ProposalTool; args: Record<string, unknown>;
  summary: string; status: 'pending'|'confirmed'|'cancelled'|'failed'; createdAt: string; resolvedAt: string|null }
createProposal(db, a: { conversationId: string; tool: ProposalTool; args: Record<string, unknown> }): Promise<Proposal | { error: string }>
  // valida os args e a existência dos ids; monta o summary pt-BR; messageId preenchido depois via attachProposals
attachProposals(db, proposalIds: string[], messageId: string): Promise<void>
confirmProposal(d: { db; processor }, id: string): Promise<Proposal>   // idempotente: se não estiver 'pending', devolve sem reaplicar
cancelProposal(db, id: string): Promise<Proposal>
listProposals(db, messageId: string): Promise<Proposal[]>
// chat.ts
CHAT_SYSTEM_PROMPT(nowIso: string): string
type Segment = { type: 'text'; text: string } | { type: 'cite'; noteId: string };
parseCitations(text: string): Segment[]
interface Conversation { id: string; createdAt: string; title: string | null }
interface Message { id: string; conversationId: string; role: 'user'|'assistant'; content: string; citedNoteIds: string[]; createdAt: string }
listConversations(db): Promise<Conversation[]>
getMessages(db, conversationId): Promise<Message[]>
deleteConversation(db, id): Promise<void>
type ChatEvent =
  | { type: 'conversation'; conversationId: string }
  | { type: 'status'; text: string }            // ex.: 'Buscando nas notas…' durante as ferramentas
  | { type: 'delta'; text: string }
  | { type: 'proposal'; proposal: Proposal }
  | { type: 'done'; message: Message };
sendMessage(d: { db; llm; embedder; processor; now?: () => Date }, a: { conversationId: string | null; text: string }): AsyncIterable<ChatEvent>
MAX_TOOL_ROUNDS = 6
```

- [ ] **Step 1:** Testes de `chatTools`:
  - `TOOL_DEFS` tem exatamente os 6 nomes, e **nenhum** contém "apagar" ou "delete".
  - `serializeNotesForLlm` inclui, por nota: `id`, "criada em terça, 24/11, 14:32 (há 3 dias)", título, texto truncado em 1 500 caracteres com `…`, datas com `id` e ações com `id` e `[feito]`/`[pendente]`. Lista vazia gera `"(nenhuma nota encontrada)"`.
  - `runReadTool` de `buscar_notas` com `{"de":"2026-11-27"}` chama `searchNotes` com `from` e `to` iguais a `'2026-11-27'` e devolve os `noteIds`. `ver_nota` com um id inexistente devolve `content` com `"nota não encontrada"` e `noteIds: []`. Arguments com JSON inválido devolvem `content` com `"argumentos inválidos"`, sem lançar erro.
- [ ] **Step 2:** Testes de `proposals`:
  - `createProposal` de `marcar_acao` com um `acao_id` existente cria uma proposta `pending` com `summary` igual a `"Marcar 'Ligar pro contador' como feita"`. Com um id inexistente, devolve `{ error }` e não cria nada.
  - `confirmProposal`:
    - `marcar_acao` deixa a ação `done`;
    - `criar_nota` cria uma nota de texto e chama `processor.submitNote`;
    - `editar_nota` atualiza o texto e chama `resubmitAfterEdit`;
    - `editar_data` atualiza a data.
    - Em todos os casos, o status vira `confirmed` com `resolvedAt`.
  - **Confirmar duas vezes** não reaplica: `criar_nota` confirmada 2 vezes gera 1 nota só.
  - `cancelProposal` gera `cancelled` sem efeito nenhum. Confirmar uma proposta cancelada não faz nada.
  - Se o alvo sumiu entre a proposta e a confirmação (a nota foi apagada), o status vira `failed` sem lançar erro.
- [ ] **Step 3:** Testes de `chat`:
  - O `CHAT_SYSTEM_PROMPT('2026-11-27T09:00:00-03:00')` contém `sexta, 27/11/2026, 09:00` e as regras da spec §4.3: só as notas, recusar fora do escopo, buscar antes de dizer que não há nada, dizer quando as notas foram feitas, citar com `[[note:<id>]]`, ações `[feito]` não são pendentes, propostas não são fatos consumados, insights só quando sustentados.
  - `parseCitations('Leve o carro [[note:abc]] hoje.')` resulta em `[text 'Leve o carro ', cite 'abc', text ' hoje.']`. Um `[[note:]]` malformado fica como texto.
  - **Loop de leitura:** o fakeLLM pede `buscar_notas` na rodada 0, e na rodada 1 responde em texto citando `[[note:<id real>]]` e `[[note:inventado]]`. Eventos: `conversation`, `status`, `delta`s e `done`. A mensagem persistida tem `citedNoteIds` só com o id real. A rodada 1 recebe a mensagem `assistant` com `toolCalls` e a mensagem `tool` correspondente.
  - **Proposta:** o fakeLLM pede `marcar_acao` → emite `proposal` (`pending`), o LLM recebe `"proposta enviada ao usuário; aguardando confirmação"` e a ação **continua** `done=false`. Depois do `done`, `listProposals(messageId)` devolve a proposta.
  - **Limite:** um fakeLLM que pede ferramenta em todas as rodadas faz `chat` ser chamado no máximo 7 vezes (6 rodadas com tools mais 1 final **sem** `tools`, que força o texto).
  - **Histórico:** a segunda mensagem na mesma conversa envia ao LLM a mensagem anterior do usuário e a resposta final. Se aquela resposta teve propostas, ela vai acrescida de `"\n[proposta: <summary> — <status>]"`.
  - **Erro no meio do stream:** persiste o texto parcial mais `" (resposta interrompida)"` e relança o `AiError`.
- [ ] **Step 4:** `npx jest src/domain/chatTools src/domain/proposals src/domain/chat`. Esperado: FAIL.
- [ ] **Step 5:** Implementar. `sendMessage`:
  1. cria a conversa se necessário (com o título igual aos 60 primeiros caracteres do texto);
  2. persiste a mensagem do usuário;
  3. em cada rodada, roda `llm.chat` com as tools, repassa os textos como `delta`, executa as leituras via `runReadTool` e as escritas via `createProposal` (emitindo `proposal`), e anexa as mensagens `assistant`/`tool`;
  4. para quando uma rodada não trouxer tool calls;
  5. persiste a resposta final, faz `attachProposals` e emite `done`.
  
  Os `noteIds` válidos para citação são a união dos devolvidos pelas leituras desta mensagem.
- [ ] **Step 6:** `npx jest src/domain/chatTools src/domain/proposals src/domain/chat`. Esperado: PASS.
- [ ] **Step 7:** Commit `feat(domain): agente do chat com ferramentas e propostas confirmáveis`.

---

### Task 10: Configurações, contexto do app e backup

**Files:**
- Create: `src/app/settings.ts`, `src/app/AppContext.tsx`, `src/app/useProcessingQueue.ts`, `src/domain/backup.ts`, `src/app/backupIO.ts`
- Modify: `app/_layout.tsx` (envolver com o `AppProvider`), `app.json` (Auto Backup)
- Test: `src/domain/backup.test.ts`

**Interfaces:**
- Produces:
```ts
// settings.ts
getApiKey(): Promise<string|null>; setApiKey(k: string|null): Promise<void>
getChatModel(): Promise<string>;   setChatModel(m: string): Promise<void>     // padrão 'gpt-4.1-mini'
getThemePref(): Promise<'system'|'light'|'dark'>; setThemePref(p): Promise<void>
testApiKey(k: string): Promise<{ ok: true } | { ok: false; reason: AiErrorKind }>  // GET /v1/models
// AppContext
useApp(): { db: SqlDb; processor: ReturnType<typeof createProcessor>; ai: ReturnType<typeof createOpenAI> | null;
            queueStatus: { paused: RunResult['paused']; pendingCount: number }; refreshAi(): Promise<void>; themePref; setThemePref }
// backup.ts (puro, testável)
BACKUP_VERSION = 1
packBackup(a: { dbBase64: string; audio: { name: string; base64: string }[]; createdAt: string }): Promise<string>   // zip em base64
unpackBackup(zipBase64: string): Promise<{ dbBase64: string; audio: { name: string; base64: string }[]; manifest: { version: number; createdAt: string } }>
// backupIO.ts
exportBackup(): Promise<void>     // gera o zip em cacheDirectory e abre o expo-sharing
importBackup(): Promise<boolean>  // document-picker → unpack → fecha o DB → substitui o arquivo e os áudios → reabre e migra
```

- [ ] **Step 1:** Escrever os testes do backup: o round trip preserva o banco e os áudios; um manifesto com `version: 2` faz `unpackBackup` rejeitar com a mensagem `'Backup de versão incompatível'`; um zip sem `memento.db` rejeita com `'Backup inválido'`.
- [ ] **Step 2:** `npx jest src/domain/backup`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `backup.ts` com `jszip` (estrutura: `manifest.json`, `memento.db`, `audio/<nome>.m4a`). O backup **não** inclui a chave da OpenAI.
- [ ] **Step 4:** `npx jest src/domain/backup`. Esperado: PASS.
- [ ] **Step 5:** Implementar `settings.ts`, `AppContext.tsx` (abre o DB, monta o `ai` a partir da chave e do modelo e cria o processor) e `useProcessingQueue.ts`, que chama `runOnce` ao montar, quando o `AppState` volta a `active`, quando a rede volta (`expo-network` `addNetworkStateListener`), logo depois de `submitNote`/`resubmitAfterEdit` e a cada 30 s enquanto houver jobs. O `queueStatus` expõe o `paused` para a UI.
- [ ] **Step 6:** `app.json`: `android.allowBackup: true`, com uma regra de backup (via config plugin próprio em `plugins/withBackupRules.js`) que inclui o banco e exclui `files/audio/`.
- [ ] **Step 7:** `npx tsc --noEmit` e `npx jest` passam. Commit `feat: configurações, contexto do app, gatilhos da fila e backup`.

---

### Task 11: Home: lista de notas e composição por texto

**Files:**
- Create: `src/ui/NoteRow.tsx`, `src/ui/ComposerBar.tsx`, `src/ui/QueueBanner.tsx`, `src/ui/EmptyState.tsx`
- Modify: `app/index.tsx`

**Interfaces:**
- Consumes: `useApp`, `listNotes`, `createNote`, `processor.submitNote`, `formatNoteStamp`.
- Produces: `<ComposerBar onSendText(text) mic={ReactNode} />`, com um slot para o `MicButton` da Task 12.

- [ ] **Step 1:** Carregar as skills `frontend-design` e `expo:expo-design-system`. A lista é agrupada por dia ("Hoje", "Ontem", "terça, 24/11"). Cada linha mostra título (ou os primeiros 60 caracteres do texto enquanto processa), uma prévia de 1 linha, um ícone de voz ou texto, a hora e o status (spinner discreto para `pending`/`processing`, e para `failed` um texto vermelho "Falhou, toque para tentar de novo", que chama `retryNote`).
- [ ] **Step 2:** Busca no header (ícone de lupa que expande o campo) e filtro por `kind` em chips horizontais. O ☰ do drawer fica no canto superior esquerdo.
- [ ] **Step 3:** `ComposerBar` fixo no rodapé, respeitando o teclado (`KeyboardAvoidingView`/`react-native-keyboard-controller`, se o template já tiver), com campo multiline e botão de enviar quando há texto. Ao enviar: `createNote({source:'text', text})`, depois `submitNote` e limpar o campo.
- [ ] **Step 4:** `QueueBanner` no topo quando `paused` é `no_key` ou `auth` ("Configure sua chave da OpenAI", com link para Configurações) ou `network` ("Sem conexão, as notas serão processadas depois").
- [ ] **Step 5:** Verificação manual no aparelho: criar uma nota de texto sem chave mostra o banner e a nota `pending`. Depois de colar a chave (o campo provisório de Configurações vem na Task 14; por enquanto, use `setApiKey` num botão de debug), a nota vira `ready` com título. Testar tema claro e escuro.
- [ ] **Step 6:** Commit `feat(ui): lista de notas e composição por texto`.

---

### Task 12: Gravação por voz: gesto, limite e atalho

**Files:**
- Create: `src/domain/micMachine.ts`, `src/ui/MicButton.tsx`, `src/ui/RecordingOverlay.tsx`, `src/app/useRecorder.ts`
- Modify: `app/index.tsx`, `app.json` (atalho do app)
- Test: `src/domain/micMachine.test.ts`

**Interfaces:**
- Produces:
```ts
type MicState = 'idle'|'recording'|'locked'|'cancelled'|'finished';
type MicEvent = { type: 'press' } | { type: 'move'; dx: number; dy: number } | { type: 'release' } | { type: 'tapSend' } | { type: 'tapCancel' } | { type: 'timeout' };
LOCK_DY = -80; CANCEL_DX = -100;
micReducer(s: MicState, e: MicEvent): MicState
useRecorder(): { start(): Promise<void>; stop(): Promise<{ uri: string; durationMs: number } | null>; cancel(): Promise<void>; meteringDb: SharedValue<number>; elapsedMs: number }
MAX_RECORDING_MS = 300_000
```

- [ ] **Step 1:** Escrever os testes da máquina:
  - press → `recording`; release → `finished`.
  - press → move `dy=-90` → `locked`; release → continua `locked`; tapSend → `finished`.
  - press → move `dx=-110` → `cancelled`; release → `cancelled`.
  - Em `locked`, move não muda nada; tapCancel → `cancelled`.
  - `timeout` em `recording` ou `locked` → `finished`.
  - press → release em menos de 300 ms continua sendo `finished` (quem chama descarta gravações com menos de 500 ms, com o toast "Segure para gravar").
- [ ] **Step 2:** `npx jest src/domain/micMachine`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `micReducer`.
- [ ] **Step 4:** `npx jest src/domain/micMachine`. Esperado: PASS.
- [ ] **Step 5:** Carregar a skill `expo:expo-animation`. Implementar `useRecorder` com `expo-audio` (`useAudioRecorder`, preset com `numberOfChannels: 1`, `bitRate: 32000`, `extension: '.m4a'`, `isMeteringEnabled: true`), pedindo permissão de microfone no primeiro uso. Ao terminar, mover o arquivo para `documentDirectory/audio/<noteId>.m4a`. `MicButton` usa o `Gesture.Pan()` do Gesture Handler (com `activateAfterLongPress` curto, de cerca de 150 ms) e despacha eventos para o `micReducer`. Haptics: `impactAsync(Medium)` ao iniciar, `selectionAsync()` ao travar e `notificationAsync(Warning)` ao cancelar. O `RecordingOverlay` substitui a barra de composição durante a gravação: timer `m:ss`, onda sonora a partir do metering (Reanimated), "‹ deslize para cancelar" e um cadeado acima do botão; quando travado, aparecem os botões 🗑️ e enviar. Um timer chama `timeout` em 300 000 ms.
- [ ] **Step 6:** Ao chegar em `finished`, criar a nota com `createNote({source:'voice', audioPath, audioDurationMs})` e chamar `submitNote`.
- [ ] **Step 7:** Atalho do ícone: o config plugin (`plugins/withShortcuts.js`) declara um shortcut estático Android "Nova nota de voz" com o deep link `memento://record`. A home, ao receber `?record=1`, inicia a gravação já em `locked`.
- [ ] **Step 8:** Verificação manual: gravar segurando, travar, cancelar, deixar o timeout de 5 minutos encerrar sozinho, gravar em modo avião (a nota fica `pending` e é processada ao voltar a rede) e usar o atalho do ícone.
- [ ] **Step 9:** Commit `feat(ui): gravação por voz com segurar, travar e cancelar, mais atalho`.

---

### Task 13: Tela da nota

**Files:**
- Create: `app/note/[id].tsx`, `src/ui/AudioPlayer.tsx`, `src/ui/ActionItem.tsx`, `src/ui/DateChip.tsx`

**Interfaces:**
- Consumes: `getNote`, `updateNoteText`, `processor.resubmitAfterEdit`, `setActionDone`, `updateAction`, `deleteAction`, `updateDate`, `deleteDate`, `deleteNote`.

- [ ] **Step 1:** Layout: um header com o título e `formatNoteStamp(createdAt)`; o `AudioPlayer` (com `useAudioPlayer` do `expo-audio`: play/pause, barra de progresso e duração) quando houver áudio; o texto editável (tocar para editar, com "Salvar" e "Cancelar"; ao salvar, `updateNoteText` e depois `resubmitAfterEdit`); a seção "Datas" com chips (tocar abre um editor de data e hora, segurar oferece remover); a seção "Ações" com **checkbox discreto** (tocar alterna `done`, segurar oferece editar ou remover); as pessoas em texto discreto.
- [ ] **Step 2:** O menu ⋯ tem "Apagar nota", com confirmação (um modal próprio, não `Alert` nativo bloqueante). Ao confirmar, `deleteNote` apaga o arquivo de áudio com `expo-file-system` e volta para a home.
- [ ] **Step 3:** Enquanto a nota está `pending`/`processing`, as seções de extração mostram um esqueleto, e a tela atualiza quando a fila termina (refetch a cada evento da fila exposto pelo `AppContext`).
- [ ] **Step 4:** Verificação manual: editar a transcrição de uma nota com "sexta" para "sábado" atualiza o chip de data depois do processamento. Marcar uma ação como feita persiste depois de reabrir. Apagar remove a nota e o `.m4a`.
- [ ] **Step 5:** Commit `feat(ui): tela da nota com player, edição e ações`.

---

### Task 14: Conversar (chat) e Configurações

**Files:**
- Create: `app/chat/index.tsx`, `app/chat/[id].tsx`, `src/ui/ChatMessage.tsx`, `src/ui/CitationCard.tsx`, `src/ui/ProposalCard.tsx`, `src/ui/DrawerContent.tsx`
- Modify: `app/_layout.tsx` (drawer customizado), `app/settings.tsx`

**Interfaces:**
- Consumes: `sendMessage`, `ChatEvent`, `listProposals`, `confirmProposal`, `cancelProposal`, `listConversations`, `getMessages`, `deleteConversation`, `parseCitations`, `getNote`, settings e backupIO.

- [ ] **Step 1:** `DrawerContent`: no topo, "Notas" e "Nova conversa" (a seção se chama "Conversar"); abaixo, a lista de conversas (título e data, segurar para apagar), como no ChatGPT; no rodapé, "Configurações".
- [ ] **Step 2:** Tela de conversa: mensagens do usuário em balão neutro e as do assistente em texto corrido. Durante o stream, o texto aparece incrementalmente. Os segmentos `cite` viram um `CitationCard` inline compacto ("📝 terça, 24/11, 14:32 · Revisão do carro") que abre `note/[id]`. A barra de composição reaproveita o `ComposerBar` e o `MicButton`: o áudio gravado aqui é transcrito via `transcriber` e enviado como **mensagem**; nada é salvo como nota e o arquivo temporário é apagado. Uma conversa nova (`chat/index`) troca a rota para `chat/[id]` ao receber o evento `conversation`. O evento `status` aparece como uma linha discreta e animada ("Buscando nas notas…") até o primeiro `delta`.
- [ ] **Step 2b:** `ProposalCard` abaixo da mensagem do assistente para cada proposta: o `summary`, os botões **Confirmar** e **Cancelar** (ambos desabilitados enquanto a chamada estiver em andamento, para evitar o toque duplo) e, depois de resolvida, o status discreto ("✓ Feito", "Cancelado", "Não foi possível aplicar"). Ao confirmar, haptic `notificationAsync(Success)`. As propostas são recarregadas com `listProposals` ao abrir a conversa.
- [ ] **Step 3:** Erros: sem chave, mostrar o aviso com link para Configurações em vez de enviar. `AiError` durante o stream exibe o trecho recebido mais a marca "(resposta interrompida)" e um botão "tentar de novo".
- [ ] **Step 4:** `settings.tsx`: campo da chave (mascarado, com botões "Testar" e "Salvar"; ao salvar, `refreshAi()`), o modelo do chat (texto com o padrão), o tema (sistema, claro ou escuro), "Exportar backup", "Importar backup" (com confirmação de que substitui tudo) e "Apagar áudios com mais de [30/90/180] dias" (apaga os arquivos e zera o `audio_path`, mantendo o texto).
- [ ] **Step 5:** Verificação manual dos critérios de aceite 2 e 3 da spec: criar uma nota com data de criação anterior (pelo botão de debug, `createNote({..., now})`, que existe só em `__DEV__`) dizendo "sexta preciso levar o carro na revisão", perguntar "o que eu preciso fazer hoje?" na sexta correspondente (ou ajustar a data da nota para que a sexta seja hoje) e conferir a citação com "terça". Marcar como feito e perguntar de novo. Depois, "e amanhã?" na mesma conversa. Critério 6: "já liguei pro contador" gera um card; confirmar deixa a ação feita e cancelar não muda nada. "Resume minha semana" funciona. "Qual a capital da Austrália?" é recusado.
- [ ] **Step 6:** Commit `feat(ui): conversar com citações e propostas, e configurações`.

---

### Task 15: Build do APK e aceite

**Files:**
- Create: `eas.json`
- Modify: `README.md` (setup, build e instalação)

- [ ] **Step 1:** `eas.json` com o perfil `preview`: `android.buildType: "apk"`, `distribution: "internal"`. Perfil `development` com `developmentClient: true`.
- [ ] **Step 2:** `npx jest` (tudo verde) e `npx tsc --noEmit` (sem erros).
- [ ] **Step 3:** Gerar o APK (`eas build -p android --profile preview`, ou localmente com `npx expo prebuild && cd android && ./gradlew assembleRelease`) e instalar no aparelho.
- [ ] **Step 4:** Rodar os 7 critérios de aceite da spec (§8) no APK de release, anotando o resultado de cada um no README em "Status do MVP".
- [ ] **Step 5:** Commit `chore: perfil EAS de APK, README e checklist de aceite`.
