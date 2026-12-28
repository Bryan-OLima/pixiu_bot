# Stack Técnica do Bot

Ferramentas e bibliotecas escolhidas. O comportamento está em [SPECS_BOT.md](SPECS_BOT.md) e as decisões de desenho em [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md).

---

## 1. Decidido

| Tema | Escolha | Observação |
| :--- | :--- | :--- |
| **Linguagem** | TypeScript sobre Node.js | Node v24 já instalado na máquina |
| **Twitch (chat e auth)** | Twurple (`@twurple/chat`, `@twurple/auth`) | Ver seção 2 |
| **Servidor HTTP** | Express | Serve a API, o front estático e a página `/alerts` |
| **Tempo real (alertas)** | SSE (Server-Sent Events) | Fluxo único: bot → página |
| **Front-end** | HTML, CSS e JavaScript simples, sem framework | Servido pelo Express. Angular só se um dia for preciso desacoplar |
| **Testes** | Vitest | Só lógica pura: interpretador de mensagens, filtros, cooldowns, orçamento diário e fila. Sem chamar APIs reais (Twitch e provedores simulados) |
| **Armazenamento** | Arquivos JSON/JSONL | Sem banco de dados |
| **LLM principal / fallback** | Gemini Flash-Lite / Groq | Modelos e cotas a confirmar ao criar as chaves |
| **Timeouts** | 4s no Gemini e 4s na Groq | Pior caso ~8s; erros registrados nas estatísticas |
| **Execução** | Terminal (`npm start`), sem gerenciador de processos | Ver seção 4 |

## 2. Twurple: pontos confirmados no código publicado (v8.2.0)
* **Reply:** `ChatMessage.isReply`, `parentMessageText`, `parentMessageUserName` e `threadMessageId`. Atende a regra de que replies não acionam o bot e o contexto no buffer.
* **Papéis do usuário:** `ChatUser.isBroadcaster`, `isMod`, `isVip` e `isSubscriber`. Atende às permissões.
* **Token:** `RefreshingAuthProvider` renova o token sozinho, com eventos `onRefresh` (para gravar o novo token) e `onRefreshFailure` (para avisar que é preciso autorizar de novo). Também aceita autorização por código de dispositivo, sem precisar de página de redirecionamento.
* **Limite de mensagens:** `onMessageRatelimit` e `onMessageFailed` permitem registrar problemas de envio.
* **Escolhido no lugar do `tmi.js`:** última versão do `tmi.js` publicada em 2021; Twurple publicada em set/2026.

## 3. Autenticação da Twitch
* Cadastrar um app de desenvolvedor na Twitch (client id e secret no `.env`).
* Autorizar a conta `Pixiu_bot` uma vez, pelo navegador, com os escopos de chat `chat:read` e `chat:edit` (confirmar a lista ao implementar). O bot nunca vê a senha.
* **Redirect da autorização** (28/12/2026): o app da Twitch (criado na conta `Pixiu_bot`) tem cadastrado `http://localhost:3737/auth/callback`. O código usa exatamente esse endereço. Se a `PORT` do `.env` mudar, o endereço precisa ser atualizado também no console da Twitch (dev.twitch.tv/console/apps). Só funciona no próprio PC (localhost).
* **Como funciona** (implementado no marco 1): sem `data/auth/tokens.json`, o bot sobe um servidor local e mostra no terminal o link `http://localhost:PORT/auth/start`. Abrir numa **janela anônima**, entrar como `Pixiu_bot` e autorizar. O bot troca o código pelos tokens, **confere se a conta é a `twitch.botUsername` do `settings.json`** (se não for, descarta e pede de novo) e grava os tokens. Usa `state` aleatório e `force_verify=true`. Código em `src/bot/auth.ts`.
* O refresh token não expira em apps com segredo, mas pode ser invalidado (troca de senha, desconexão do app). Nesse caso, basta autorizar de novo.
* Os tokens renovados ficam em `data/auth/tokens.json` (fora do git), não no `.env`, porque mudam a cada renovação.

## 4. Execução
* O bot roda numa janela de terminal, iniciada à mão antes da live (`npm start`). Sem `pm2`, serviço do Windows ou início automático por enquanto.
* **Reinício automático:** `npm start` chama um script curto que reinicia o bot se ele cair, após 5s de espera. `Ctrl+C` encerra de vez.
* **Encerramento limpo:** o bot grava o que estiver pendente (estatísticas, contador diário) antes de sair. O caminho recomendado é o botão **"Encerrar bot"** da dashboard (`POST /api/shutdown`, protegido pela senha; encerra a sessão e fecha o bot, ver [API_BOT.md](API_BOT.md)). `Ctrl+C` faz o mesmo, mas é a opção de reserva.
* **Saída intencional x queda:** o botão encerra com código de saída 0, e o script de reinício **não** reinicia nesse caso. Qualquer outro código é tratado como queda e reinicia o bot.
* **Erro de configuração ao iniciar** (implementado no marco 1): `.env` ou `config/` inválidos fazem o bot sair com **código 2**, depois de mostrar o erro. O supervisor (`scripts/supervisor.mjs`) **não** reinicia nesse caso, para não entrar em loop; basta corrigir e rodar `npm start` de novo.
* **Execução:** `npm start` compila (`tsc`, saída em `dist/`) e sobe o supervisor. `npm run start:once` roda uma vez, sem supervisor. O `.env` é lido com `process.loadEnvFile` do Node (sem biblioteca extra); Node **22 ou mais novo** (`engines` do `package.json`).
* **Cuidados no Windows:**
  * Clicar ou selecionar texto dentro da janela do prompt **pausa o processo** (modo "Seleção Rápida"). Desativar esse modo nas propriedades da janela, ou usar o Windows Terminal. Se o bot parecer travado, aperte `Esc`.
  * Fechar a janela encerra o bot.
  * Desativar a suspensão do PC durante a live.
* **Consumo esperado:** CPU perto de zero e algumas dezenas de MB de RAM. Estimativa a medir quando houver código.
* O terminal mostra o IP da rede, os logs e os erros ao vivo.
* **Endereços mostrados** (decisão do streamer, 28/12/2026): todos os IPv4 privados (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`), cada um com o nome do adaptador (ex.: `Wi-Fi: http://192.168.0.15:3000`). Adaptadores com cara de virtual (`vEthernet`, `WSL`, `VirtualBox`, `VPN`, `Hyper-V`) vão para o fim, marcados "(virtual)"; nenhum é escondido. Sem variável para fixar o endereço por enquanto.
* **Comandos npm previstos:** `npm start` (bot com reinício automático), `npm run set-password` (define ou redefine a senha da dashboard), `npm test` (Vitest) e `npm run dev:mock` (ver abaixo).
* **Como testar sem ir ao ar** (decisão do streamer, 28/12/2026):
  * **Canal de teste:** o próprio canal da conta `Pixiu_bot`, apontado pelo `TWITCH_CHANNEL` do `.env`. O streamer testa ali por conta própria (o chat funciona mesmo com o canal offline; transmissões de teste também servem). Trocar de canal é só mudar essa linha.
  * **Sem modo "só registrar" (`DRY_RUN`):** descartado; os testes reais acontecem no canal do `Pixiu_bot`.
  * **`npm run dev:mock`:** sobe o servidor com estatísticas, fila e alertas de exemplo, sem Twitch e sem chave de API, para desenvolver e revisar o front sem gastar nada. Nomes e textos inventados e inofensivos.
  * **Vitest sem rede:** interpretação, filtros, cooldowns, orçamento e fila, com Twitch e provedores simulados.

## 5. Estrutura do repositório
O código do bot fica em um **repositório próprio, separado do HUD**. Um único `package.json`, com o front como subpasta; se o front crescer demais, separa-se depois.

```
pixiu-bot/
├── src/
│   ├── bot/         (Twurple, interpretação de mensagens, ações, cooldowns)
│   ├── ai/          (Gemini, Groq, fallback, timeouts, orçamento diário)
│   ├── moderation/  (filtros, fila de aprovação, registro)
│   ├── stats/       (coleta e gravação)
│   └── server/      (Express, API, SSE, login, encerramento)
├── web/             (front: dashboard e /alerts)
├── config/          (actions, permissions, blocklist, limits, personas, messages, settings)
├── data/            (ignorado pelo git: stats, moderation, auth, optout, usage.json, session.json)
├── design/          (imagens de referência do front)
├── docs/            (estes MDs)
├── scripts/         (reinício automático do bot)
├── tests/
├── .env.example
└── .gitignore
```

**Situação atual (28/12/2026):** a pasta `Bot/` (dentro do workspace `live/`, ao lado de `docs/hud/`) é a raiz do repositório, já no GitHub (`github.com/Bryan-OLima/pixiu_bot`). Tem `docs/`, `config/` (desde o marco 1: actions, permissions, personas, messages, settings e blocklist), `design/` e, na raiz, `CLAUDE.md`, `README.md`, `.gitignore`, `.gitattributes`, `REVISAO_PLANEJAMENTO.md` e `TODO_USUARIO_BOT.md` (os dois últimos ficam fora de `docs/` porque são acompanhamento do projeto). As demais pastas (com `.gitkeep`) e o `.env.example` foram criados em 28/12/2026; a tarefa de setup inicial foi concluída e o arquivo dela, apagado. `data/` é criada pelo bot ao rodar.

**Visibilidade:** o repositório é **público** por decisão do streamer: serve de portfólio e mostra como o projeto foi pensado. Consequências: nunca commitar segredos (o `.gitignore` cobre `.env` e `data/`), e a lista de bloqueio fica visível. Se isso virar problema, o repositório passa a privado e as regras são revistas. O repositório de **relatórios** ([STATS_BOT.md](STATS_BOT.md)) é outro e privado: `github.com/Bryan-OLima/pixiu_reports`.

## 6. Logs técnicos
Diferentes das estatísticas e da moderação: registram o funcionamento do bot, para achar erros.
* Um arquivo por dia em `data/logs/` (fora do git).
* Nível configurável (`erro`, `aviso`, `info`, `debug`), padrão `info`.
* Erros e avisos também aparecem no terminal.
* Logs com mais de **14 dias** são apagados automaticamente.
* Não registram texto de mensagens do chat nem chaves e tokens.

## 7. Ainda a decidir
* **Telas:** todas desenhadas e documentadas em [FRONTEND_BOT.md](FRONTEND_BOT.md).
* **Estrutura do `limits.json`:** depois de estudar o funcionamento de cada provedor.
* **Dependências do botão "Enviar relatório":** decidido em 28/12/2026 ([STATS_BOT.md](STATS_BOT.md), seção 3.1): clone separado do repositório privado, caminho em `REPORTS_REPO_PATH` no `.env`, credenciais do git do PC. Repositório criado: `github.com/Bryan-OLima/pixiu_reports` (privado). Falta clonar fora da pasta do código e preencher `REPORTS_REPO_PATH`.
* **Contrato da API (endpoints):** definido em [API_BOT.md](API_BOT.md). O login está definido em [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md), seção 13.
