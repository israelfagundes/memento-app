# Memento — Especificação do MVP

Bloco de notas pessoal por voz e texto. Você grava ou digita notas e depois faz perguntas sobre elas ("o que eu preciso fazer hoje?"). O app responde com base nas suas notas, citando quando cada uma foi feita e acrescentando insights.

Data da especificação: 2026-11-27.

## 1. Escopo

- **Uso pessoal, um único usuário.** Sem login, sem backend próprio, sem multi-tenant.
- **Plataforma:** Expo (React Native) + TypeScript. Alvo do MVP: Android, instalado via APK. O código não deve impedir iOS no futuro.
- **Idioma:** interface e notas em português (pt-BR).

## 2. Arquitetura

```
┌──────────────────────── App (Android) ────────────────────────┐
│ UI (expo-router + drawer)                                      │
│   Notas (home) · Nota · Perguntar (chat) · Configurações       │
│                                                                │
│ Domínio                                                        │
│   NoteService · ProcessingQueue · Retriever · ChatService      │
│                                                                │
│ Portas (interfaces trocáveis)                                  │
│   Transcriber · Embedder · LLM                                 │
│        └── implementação MVP: OpenAI (fetch direto)            │
│                                                                │
│ Persistência local                                             │
│   expo-sqlite · arquivos de áudio (documentDirectory)          │
│   expo-secure-store (chave da OpenAI)                          │
└────────────────────────────────────────────────────────────────┘
```

- Todo dado vive no aparelho. Só o necessário vai para a API: o áudio para transcrever, o texto para extração e embeddings, e os trechos relevantes para responder.
- A chave da OpenAI é colada pelo usuário em Configurações e guardada no `expo-secure-store`.
- Cada capacidade de IA fica atrás de uma interface (`Transcriber`, `Embedder`, `LLM`). Trocar de provedor deve exigir só uma nova implementação, sem mexer no domínio.

## 3. Modelo de dados (SQLite)

| Tabela | Campos principais |
|---|---|
| `notes` | `id`, `created_at` (ISO, com fuso), `updated_at`, `source` (`voice` \| `text`), `audio_path?`, `audio_duration_ms?`, `text` (transcrição ou texto digitado), `title?`, `kind?` (`task` \| `idea` \| `reminder` \| `log` \| `other`), `status` (`pending` \| `processing` \| `ready` \| `failed`), `error?` |
| `note_dates` | `id`, `note_id`, `date` (YYYY-MM-DD), `time?` (HH:mm), `label` (trecho original, ex.: "sexta que vem") |
| `note_actions` | `id`, `note_id`, `text`, `due_date?`, `done` (bool), `done_at?` |
| `note_people` | `note_id`, `name` |
| `chunks` | `id`, `note_id`, `ord`, `text`, `embedding` (BLOB, Float32Array) |
| `jobs` | `id`, `note_id`, `step` (`transcribe` \| `extract` \| `embed`), `attempts`, `next_run_at`, `last_error?` |
| `conversations` | `id`, `created_at`, `title?` |
| `messages` | `id`, `conversation_id`, `role` (`user` \| `assistant`), `content`, `cited_note_ids` (JSON), `created_at` |

Migrações versionadas com `PRAGMA user_version`.

## 4. Fluxos

### 4.1 Captura

- **Barra de composição** fixa no rodapé da lista de notas, no estilo do ChatGPT: um campo de texto mais o botão de microfone.
  - Digitar e enviar gera uma nota de texto.
  - **Segurar o microfone** grava. **Arrastar para cima** trava a gravação (a partir daí, um toque em enviar finaliza). **Arrastar para a esquerda** cancela. Feedback háptico em cada transição.
  - Sem pausar e continuar. **Limite de 5 minutos**: ao atingir, a gravação finaliza e é enviada automaticamente.
- **Áudio:** `expo-audio`, AAC mono, 32 kbps, salvo em `documentDirectory/audio/<id>.m4a`.
- **Atalho do ícone do app** (pressionar e segurar): "Nova nota de voz" abre o app com a gravação travada já iniciada.
- A nota aparece na lista **imediatamente**, com status "processando".

### 4.2 Pipeline de processamento (fila offline)

Para cada nota: `transcribe` (só voz) → `extract` → `embed`.

- A fila é persistida na tabela `jobs` e roda quando o app está aberto e há rede (`expo-network`). Novas tentativas com backoff exponencial (até 5). Depois disso a nota fica `failed`, com um botão "tentar de novo".
- **Transcrição:** `gpt-4o-transcribe`, com `language: "pt"`.
- **Extração:** uma chamada ao LLM com *structured outputs* (JSON Schema). A entrada é o texto da nota, mais `created_at` com dia da semana e fuso do aparelho. A saída:
  ```json
  {
    "title": "string curta",
    "kind": "task|idea|reminder|log|other",
    "dates": [{ "date": "YYYY-MM-DD", "time": "HH:mm|null", "label": "trecho original" }],
    "actions": [{ "text": "string", "due_date": "YYYY-MM-DD|null" }],
    "people": ["string"]
  }
  ```
  Referências relativas ("amanhã", "sexta que vem", "dia 10") são resolvidas para **datas absolutas** a partir de `created_at`.
- **Embeddings:** `text-embedding-3-small`. Notas com até cerca de 250 palavras geram um chunk. Notas maiores são divididas em trechos de cerca de 200 palavras com sobreposição de cerca de 30, quebrando em fim de frase. O título é prefixado em cada chunk.
- **Edição** do texto de uma nota reenfileira `extract` e `embed`. O estado `done` das ações é preservado quando o texto da ação continua igual.

### 4.3 Perguntar (chat)

- Acessado pelo drawer (☰). Lista de conversas no estilo do ChatGPT e uma barra de composição com texto e voz (o mesmo gesto; a voz é transcrita e enviada como pergunta, **nunca vira nota**).
- **Só leitura:** o chat não cria nem altera notas.
- **Recuperação (busca híbrida):**
  1. **Interpretação da pergunta** (LLM com *structured outputs*), usando a data e hora atuais e as últimas mensagens da conversa: devolve `{ date_range?: {from, to}, include_done: bool, search_query: string }`. Exemplo: "e amanhã?", depois de "o que tenho hoje?", resolve para o intervalo de amanhã.
  2. **Filtro estruturado:** as notas com `note_dates` ou `note_actions.due_date` no intervalo, ou criadas no intervalo quando a pergunta é sobre "o que anotei ontem".
  3. **Busca vetorial:** o embedding de `search_query` contra todos os `chunks`, por cosseno em memória, top-k = 8.
  4. **Fusão:** a união dos dois conjuntos, sem duplicatas e limitada a cerca de 12 notas. As notas do filtro de data têm prioridade.
- **Resposta:** gerada em streaming pelo LLM (`gpt-4.1-mini` ou o modelo equivalente atual, configurável). O contexto inclui, para cada nota, `id`, data e hora de criação (por extenso, com dia da semana), título, texto, datas extraídas e ações com estado. As ações concluídas são marcadas como feitas e não aparecem como pendentes.
  - O prompt exige: responder só com base nas notas, **citar quando foram feitas** e, se não houver nada, dizer que não há nada (sem inventar).
  - **Insights** quando o contexto permitir: algo pendente há X dias, um assunto que aparece em várias notas, notas relacionadas, conflitos de data e hora.
  - As citações vêm como marcadores `[[note:<id>]]`, que a UI transforma em **cards clicáveis** ("📝 Terça, 24/11, 14:32 — Revisão do carro") que abrem a nota.

### 4.4 Notas

- **Home = lista cronológica** (a mais recente no topo), agrupada por dia, com título, prévia, ícone de voz ou texto e status. Tem busca por texto (LIKE) e filtro por `kind`.
- **Tela da nota:** player de áudio, texto editável, datas extraídas (editáveis e removíveis), ações extraídas com **checkbox discreto** (editáveis e removíveis), pessoas, data de criação e um botão de apagar (com confirmação, que remove também o áudio, os chunks e os jobs).

### 4.5 Configurações (via drawer)

- Chave da OpenAI (com um botão de testar).
- Exportar e importar backup (`.zip` com o banco mais os áudios), compartilhado via `expo-sharing` e importado via `expo-document-picker`.
- Apagar áudios com mais de N dias (mantendo o texto).
- Tema: sistema, claro ou escuro.

### 4.6 Backup

- Exportar e importar manualmente, como na seção 4.5.
- **Auto Backup do Android** ligado, incluindo o banco SQLite e excluindo a pasta de áudio (limite de 25 MB).

## 5. Interface

- **Navegação:** `expo-router` com **drawer** (☰ no canto superior esquerdo). A home é a lista de notas, e o drawer leva a Perguntar (e ao histórico de conversas) e a Configurações.
- **Visual:** minimalista neutro, no estilo do app do ChatGPT. Branco ou preto, escala de cinzas, fonte do sistema ou Inter, quase nenhuma cor de destaque. **Claro e escuro seguindo o sistema.**
- **Gesto do microfone:** Reanimated + Gesture Handler + `expo-haptics`. Durante a gravação, um contador de tempo e uma onda sonora (metering do `expo-audio`).
- **Skills de UI a usar na implementação:** `frontend-design`, `expo:expo-design-system`, `expo:expo-animation`, `expo:expo-router`.

## 6. Stack técnica

- Expo SDK estável mais recente, TypeScript estrito, **development build** (o Expo Go não serve).
- `expo-router`, `expo-sqlite`, `expo-audio`, `expo-file-system`, `expo-secure-store`, `expo-network`, `expo-haptics`, `expo-sharing`, `expo-document-picker`, `react-native-reanimated`, `react-native-gesture-handler`.
- Chamadas à OpenAI via `fetch` (com streaming via SSE para o chat), sem SDK pesado, se o SDK não funcionar bem no React Native.
- Build: EAS Build (perfil `preview`, APK) ou `npx expo run:android`.

## 7. Testes

Testes unitários (Jest) para:
- Montagem do prompt de extração e validação ou normalização do JSON extraído.
- Chunking.
- Similaridade por cosseno e fusão dos resultados (filtro de data mais vetorial).
- Montagem do contexto do chat e parsing das citações `[[note:id]]`.
- Fila: transições de estado, backoff e retomada.

As portas (`Transcriber`, `Embedder`, `LLM`) têm *fakes* para os testes. A UI é validada manualmente no aparelho.

## 8. Critérios de aceite do MVP

1. Gravar uma nota de voz sem internet. Ao voltar a rede, ela é transcrita, ganha título e fica pesquisável, sem ação do usuário.
2. Na terça, gravar "sexta preciso levar o carro na revisão". Na sexta, perguntar "o que eu preciso fazer hoje?": a resposta cita essa nota, informando que foi feita na terça.
3. Marcar a ação como feita. A mesma pergunta deixa de tratá-la como pendente.
4. Editar a transcrição de uma nota: as datas e ações extraídas se atualizam.
5. Exportar o backup, apagar os dados do app, importar e ter tudo de volta, incluindo os áudios.
6. Claro e escuro corretos. O gesto de segurar, travar e cancelar funciona com feedback háptico.

## 9. Roadmap (fora do MVP)

- Widget na tela inicial do Android.
- Concluir ações por voz ou texto ("já liguei pro contador"), com confirmação.
- Notificação matinal e resumo semanal.
- Tela de padrões e temas recorrentes.
- Backup automático no Google Drive.
- Ler respostas em voz alta (TTS).
- Transcrição local (Whisper) para privacidade do áudio.
- Teste comparativo de transcrição em português: OpenAI contra Gemini, com notas reais.
