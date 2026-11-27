# Memento

Bloco de notas pessoal por voz e texto, com um chat que conversa com as suas notas. Você grava ou digita notas e depois pergunta coisas como "o que eu preciso fazer hoje?". O app responde com base nas notas, diz quando cada uma foi feita e pode propor alterações (marcar uma ação como feita, criar ou editar uma nota), que só são aplicadas quando você confirma.

- Especificação: [`docs/spec.md`](docs/spec.md)
- Plano de implementação: [`docs/superpowers/plans/2026-11-27-memento-mvp.md`](docs/superpowers/plans/2026-11-27-memento-mvp.md)

## Como funciona

- **Captura:** segure o microfone para gravar (arraste para cima para travar, para a esquerda para cancelar; limite de 5 minutos) ou digite na barra inferior. Pressionar e segurar o ícone do app mostra o atalho "Nova nota de voz".
- **Processamento:** cada nota passa por uma fila offline: transcrição (`gpt-transcribe`), extração de título, datas absolutas, ações e pessoas (LLM com saída estruturada) e embeddings (`text-embedding-3-small`). Sem rede ou sem chave, a nota fica na fila e é processada depois.
- **Conversar:** um agente com ferramentas de busca híbrida (filtro por data mais busca vetorial) e propostas de alteração com confirmação. Responde só sobre as notas.
- **Dados:** tudo fica no aparelho (SQLite e arquivos de áudio). A chave da OpenAI fica no Keystore do Android (`expo-secure-store`).

## Requisitos

- Node 20 ou mais recente e uma conta Expo, para o EAS Build.
- Uma chave da OpenAI, que você cola em Configurações dentro do app.

## Rodar em desenvolvimento

O app usa módulos nativos (áudio, SQLite, gestos), então o Expo Go não serve: é preciso um development build.

```bash
npm install
npx eas-cli@latest build -p android --profile development   # gera e instala o APK de desenvolvimento
npx expo start --dev-client
```

Com o Android Studio e o SDK instalados, dá para usar `npx expo run:android` no lugar do EAS.

## Gerar o APK para uso

```bash
npx eas-cli@latest build -p android --profile preview
```

Baixe o APK pelo link que o EAS mostrar e instale no celular, permitindo a instalação de fontes desconhecidas.

## Testes e checagens

```bash
npm test             # Jest: domínio, banco (better-sqlite3 em memória), cliente OpenAI com fetch simulado
npm run typecheck
npm run lint
npx expo-doctor
```

## Status do MVP: critérios de aceite (spec §8)

Verificados com testes automatizados, sem aparelho:

| # | Critério | Situação |
|---|---|---|
| 1 | Nota gravada offline é processada quando a rede volta | Fila coberta por testes (`queue.test.ts`). **Falta conferir no aparelho** |
| 2 | "O que eu preciso fazer hoje?" na sexta cita a nota de terça | Busca coberta por testes (`retrieval.test.ts`, cenário de aceite 2). **Falta conferir no aparelho com a OpenAI** |
| 3 | Marcar a ação como feita faz ela deixar de aparecer como pendente | Testes em `retrieval`, `chatTools` e `proposals`. **Falta conferir no aparelho** |
| 4 | Editar a transcrição atualiza datas e ações | Testes em `queue.test.ts` (reprocessamento e corrida de edição). **Falta conferir no aparelho** |
| 5 | Exportar, apagar e importar o backup devolve tudo | Empacotamento coberto por testes (`backup.test.ts`). **Falta conferir a restauração no aparelho** |
| 6 | "Já liguei pro contador" gera um card; confirmar aplica e cancelar não muda nada; perguntas fora do escopo são recusadas | Propostas e loop do agente cobertos por testes. **Falta conferir a recusa com o modelo real** |
| 7 | Tema claro e escuro; gesto de segurar, travar e cancelar com vibração | Máquina de estados do gesto coberta por testes. **Falta conferir no aparelho** |

Para testar no aparelho, use o botão de desenvolvimento em Configurações, que só aparece em builds de desenvolvimento: "Criar nota de teste (3 dias atrás)".
