# API do Bot (contratos)

Contrato entre o front ([FRONTEND_BOT.md](FRONTEND_BOT.md)) e o bot. Serve para que front e backend possam ser feitos separados, ou pelo mesmo chat, sem divergir. Os dados vêm de [STATS_BOT.md](STATS_BOT.md) e [MODERATION_BOT.md](MODERATION_BOT.md); o login, de [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md), seção 13.

Contrato revisado e aprovado. Os pontos em aberto estão na seção 9.

---

## 1. Convenções
* **Base:** `http://IP:PORTA` (porta `3737`). O mesmo servidor entrega o front e a API. Rotas da API começam com `/api`.
* **Formato:** JSON em UTF-8. Campos de data em ISO 8601 UTC (`2026-12-23T21:04:12Z`). Exceção: o `id` de sessão é o nome do arquivo, que usa o **horário local** (`2026-12-23_1900` = 19:00 em Brasília = `22:00Z`). Durações em segundos (`...Sec`) ou milissegundos (`...Ms`), sempre no nome do campo.
* **Relógio:** respostas que têm contagem regressiva trazem `serverNow`. O front calcula o tempo restante com `expiresAt - serverNow`, sem depender do relógio do aparelho.
* **Cache:** toda resposta da API leva `Cache-Control: no-store`.
* **Nada sensível:** a API nunca devolve chaves, tokens da Twitch, hash da senha nem configuração sensível.
* **Erros:** sempre `{ "error": "codigo", "message": "texto curto em português" }`, com o status HTTP adequado. Códigos na seção 8.
* **Erros não derrubam o bot:** qualquer exceção de uma rota vira `500 internal_error`.

## 2. Autenticação
* Cookie de sessão `HttpOnly` + `SameSite=Strict`, 30 dias renovados a cada uso.
* Toda rota `/api/*` exige sessão, **exceto** `POST /api/login`.
* Rotas que alteram estado (`POST`, `PUT`, `DELETE`) conferem o cabeçalho `Origin` (CSRF). Origem diferente: `403 bad_origin`.
* Corpo JSON de até 16 KB; as rotas `/api/config/*` aceitam até 256 KB (system prompts longos).
* Páginas: `/` (dashboard), `/alerts` e `/login`. Sem sessão, as duas primeiras redirecionam para `/login`.
* Cliente futuro (APK): `Authorization: Bearer <token>` em vez do cookie. Ver seção 9.
* **Não há logout; há Encerrar bot.** A rota `POST /api/shutdown` é a do botão **Encerrar bot**: encerra a sessão do aparelho **e fecha o bot** (seção 6). Não existe logout que só desloga. Fora isso, a sessão acaba por expiração (30 dias) ou por `npm run set-password`, que apaga todas.

### `POST /api/login`
Pedido: `{ "password": "..." }`

| Status | Corpo | Quando |
| :--- | :--- | :--- |
| 200 | `{ "ok": true }` e cookie de sessão | Senha correta |
| 401 | `{ "error": "invalid_password", "attemptsLeft": 3 }` | Senha errada |
| 429 | `{ "error": "locked", "retryAfterSec": 872 }` | 5 erros do mesmo IP em 15 min |

Regras: o bloqueio vale por IP; com o IP bloqueado, mesmo a senha certa é recusada até o fim do prazo. `attemptsLeft` alimenta a mensagem "Restam N tentativas". O 5º erro já responde `429 locked` (marco 5, 29/12/2026). Um corpo sem `password` devolve `400 bad_request`.

### `GET /api/session`
Usado pelo front ao abrir qualquer página.
* `200 { "ok": true }`: sessão válida.
* `401 { "error": "no_session" }`: nunca logou neste aparelho (o front mostra o login normal).
* `401 { "error": "session_expired" }`: havia cookie, mas a sessão expirou ou foi apagada (o front mostra a faixa "Sua sessão expirou. Entre novamente.").

## 3. Status e sessões

### `GET /api/status`
Alimenta o cabeçalho (todas as telas).
```json
{
  "bot": "Pixiu_bot",
  "channel": "siujoga",
  "uptimeSec": 8040,
  "url": "http://192.168.0.180:3737",
  "chips": {
    "twitch": { "state": "ok", "label": "OK", "detail": null },
    "gemini": { "state": "warn", "label": "timeout", "detail": "Falhou (timeout) às 21:04." },
    "groq":   { "state": "ok", "label": "OK", "detail": null }
  },
  "alertsPending": 3,
  "currentSession": "2026-12-23_1900",
  "serverNow": "2026-12-23T21:14:00Z"
}
```
* `chips` (marco 6, 29/12/2026): `state` é `ok`, `warn` ou `down`; `label` vai no lugar do "OK" (`OK`, `caiu`, `429`, `timeout`, `erro`, `vazia`, `cota`); `detail` é o motivo para o hover. Regras em [FRONTEND_BOT.md](FRONTEND_BOT.md), seção 3.1. Os provedores seguem os `id` do `limits.json`.
* `alertsPending` é o número da aba "Alertas (n)": itens aguardando decisão na fila de aprovação.

### `GET /api/status/stream` (SSE)
Tempo real do cabeçalho (marco 6, 29/12/2026): ao abrir, manda um evento `status` com o mesmo conteúdo do `/api/status`; depois, um novo `status` sempre que um chip ou o `alertsPending` muda (o servidor confere a cada segundo, só enquanto houver página aberta), e `ping` a cada 20 s. As páginas continuam consultando o `/api/status` a cada 5 s, como reserva.

### `GET /api/sessions`
Lista as sessões (um arquivo por execução em `data/stats/`), da mais nova para a mais antiga.
```json
{ "sessions": [
  { "id": "2026-12-23_1900", "startedAt": "2026-12-23T22:00:00Z", "current": true },
  { "id": "2026-12-22_2100", "startedAt": "2026-12-23T00:00:00Z", "current": false }
] }
```
O `id` é o nome do arquivo sem a extensão. O rótulo ("23/12/2026 19:00 (Atual)") é montado pelo front.

## 4. Dashboard

### `GET /api/stats?session=<id>`
`session` é opcional (padrão: a atual). Tudo é **calculado na hora** a partir dos eventos da sessão. Escopo: sessão.
```json
{
  "session": "2026-12-23_1900",
  "requests": { "total": 155, "ok": 118, "cooldown": 19, "denied": 9, "modQuota": 9 },
  "blocks": {
    "cooldown":     { "total": 19, "user": 12, "action": 5, "global": 2 },
    "denied":       { "total": 9, "permission": 7, "idle": 2 },
    "blockedInput": { "total": 3 },
    "queue":        { "rejected": 2, "expired": 1, "full": 0, "approved": 4 },
    "blockedOutput":{ "total": 2, "filter": 1, "aiRefused": 1 },
    "quotaError":   { "total": 1 }
  },
  "providers": {
    "gemini": { "calls": 115, "errors": { "429": 1, "timeout": 2, "erro": 0, "vazia": 0, "recusa": 1 }, "skipped": 4, "fallbacks": 0, "avgLatencyMs": 640 },
    "groq":   { "calls": 9, "errors": { "429": 1, "timeout": 2, "erro": 0, "vazia": 0, "recusa": 0 }, "skipped": 0, "fallbacks": 6, "avgLatencyMs": 410 }
  },
  "tokens": { "in": 183000, "out": 9400, "inByProvider": { "gemini": 171000, "groq": 12000 } },
  "timeline": [ { "start": "2026-12-23T22:00:00Z", "gemini": 4, "groq": 0 } ],
  "actions":  [ { "id": "resumo", "count": 40 } ],
  "personas": [ { "id": "narrador", "name": "Ironildo, o narrador sarcástico", "count": 73, "default": true } ],
  "topUsers": [ { "user": "fulano", "count": 18 } ],
  "optoutCount": 3,
  "restarts": 0
}
```
Definições (iguais às do FRONTEND):
* `ok` = `ok` + `review_approved`. `cooldown` = `cooldown_user` + `cooldown_action` + `cooldown_global`. `denied` = `denied` + `idle` (chat parado).
* `modQuota` = `blocked_input` + `blocked_output` + `review_rejected` + `review_expired` + `queue_full` + `quota_error`.
* `total` = `ok` + `cooldown` + `denied` + `modQuota`. Nas linhas de `blocks`: `blockedInput` + `queue.rejected` + `queue.expired` + `queue.full` + `blockedOutput` + `quotaError` = `modQuota` (`queue.approved` já está em `ok`).
* **Formato dos provedores** (marco 6, 29/12/2026): `providers` é um mapa pelo `id` do `limits.json` (antes havia `gemini` e `groq` fixos), e todos têm os mesmos campos. `restarts` conta as quedas da sessão. `personas` traz o `name` e todas as personas do `personas.json`, mesmo com zero. A sessão antiga tem a linha do tempo até o último evento; a atual, até agora. Sessão inexistente: `404`; id fora do formato: `400`.
* Os números dos provedores vêm da lista `attempts` dos eventos ([STATS_BOT.md](STATS_BOT.md), seção 1):
  * `calls`: **todas** as tentativas daquele provedor, com ou sem sucesso (toda chamada gasta cota), inclusive as que foram para a fila, foram barradas na saída ou rejeitadas.
  * `errors`: falhas daquele provedor por tipo (`429`, `timeout`, `erro`, `vazia`, `recusa`).
  * `skipped`: vezes em que o provedor foi pulado por estar em pausa automática.
  * `fallbacks`: pedidos em que aquele provedor respondeu **depois** de uma falha ou pausa de outro.
  * `avgLatencyMs`: média das tentativas daquele provedor.
* `tokens`: soma de `tokensIn`/`tokensOut` de todas as tentativas (os `null` não contam). Os números do exemplo são ilustrativos.
* `actions` e `personas` contam só respostas enviadas (`ok`). `topUsers` já vem **sem** quem está em opt-out, no máximo 5, em ordem decrescente.
* `timeline`: um bucket por 15 minutos, do início da sessão até agora, incluindo buckets zerados.
* `tokens` não traz texto algum.
* Rótulos e ordem dos cartões são do front; limites e nome do modelo vêm de `/api/quota`.

### `GET /api/quota`
Escopo: **dia de cota do provedor** ("HOJE"). Limites vêm de `config/limits.json`.
```json
{
  "providers": [
    { "id": "gemini", "role": "principal", "model": "gemini-3.5-flash-lite", "unit": "RPD", "used": 148, "limit": 500, "cap": 475, "resetsAt": "2026-12-24T08:00:00Z" },
    { "id": "groq",   "role": "fallback",  "model": "openai/gpt-oss-20b",    "unit": "RPD", "used": 9,   "limit": 100, "cap": 95,  "resetsAt": null }
  ],
  "cooldowns": {
    "userSec": 60,
    "globalPerMin": 5,
    "actionSec": { "resumo": 45, "vibe": 45, "enquete": 45, "explica": 20, "pergunta": 20 }
  }
}
```
Lista na ordem do `limits.json` (marco 6, 29/12/2026; antes, chaves fixas e `label`): `model` é o modelo principal, de onde o front monta o rótulo; `role` diz se é o principal ou o fallback; `cap` é o teto efetivo (limite × porcentagem). `unit` e os limites vêm da configuração; `used` vem do contador `data/usage.json` ([ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md), seção 8); `cooldowns` vem de `config/actions.json` e da configuração global.
`resetsAt`: a próxima meia-noite no fuso do provedor (Gemini); `null` na janela deslizante de 24 h (Groq).

### Atualização
O front consulta `/api/status`, `/api/stats` e `/api/quota` a cada **5 segundos** enquanto a aba estiver visível. O cabeçalho também recebe `/api/status/stream`, para os chips mudarem na hora; os cartões seguem só na consulta de 5 s.

## 5. Alertas

### `GET /api/alerts`
Estado inicial da página. Escopo: **sessão atual** (não aceita `session`).
```json
{
  "serverNow": "2026-12-23T21:14:00Z",
  "pending": [
    {
      "id": "3f9c2a1e-7b4d-4c8e-9a21-5d6e0f1b2c3d",
      "direction": "output",
      "user": "dark_parry",
      "action": "explica",
      "persona": "narrador",
      "request": "@Pixiu_bot explica o parry desse boss?",
      "response": "Parry é desviar no último frame, mas desse jeito vai dar merda de novo.",
      "flagged": ["merda"],
      "createdAt": "2026-12-23T21:13:36Z",
      "expiresAt": "2026-12-23T21:14:06Z"
    }
  ],
  "blocksN1": [
    { "id": "a71e04c2-9d3f-4b6a-8e15-c2f9d0b7e431", "ts": "2026-12-23T21:12:00Z", "user": "spam_coins99",
      "category": "dadosPessoais", "direction": "input", "flagged": ["fulano@exemplo.com"],
      "request": "@Pixiu_bot resume aí, me chama no fulano@exemplo.com", "response": null }
  ],
  "inputN2": [
    { "id": "c5b8d2f0-1e4a-4f7c-b3d9-6a0e2c8f1d47", "ts": "2026-12-23T21:14:00Z", "user": "guga_fps",
      "flagged": ["porra"],
      "request": "@Pixiu_bot que boss chato da porra, explica o ataque dele?" }
  ],
  "limits": { "queueMax": 5, "reviewTimeoutSec": 30 }
}
```
* `id`: UUID v4, o mesmo do registro de moderação ([MODERATION_BOT.md](MODERATION_BOT.md), seção 5).
* `category` também vem nos itens de `pending` (marco 5, 29/12/2026), para o cartão mostrar o tipo.
* `direction`: `input` (ENTRADA) ou `output` (SAÍDA). Na fila: `output` é resposta da IA com termo do nível 2; `input` é pedido com termo de `ofensas`, segurado antes da API (nesse caso `response` é `null` e o destaque fica em `request`).
* `flagged` lista os termos que causaram o item, para o destaque em âmbar.
* `request` e `response` usam os mesmos nomes do registro de moderação. `category` é a **chave da categoria no `config/blocklist.json`** ([FILTERS_BOT.md](FILTERS_BOT.md)), a mesma gravada no registro de moderação: `racismo`, `homofobia`, `ameacas`, `dadosPessoais`, etc. O front traduz para o rótulo exibido (`ameaça`, `dado pessoal`, ...).
* `blocksN1` e `inputN2`: os mais recentes primeiro, no máximo 50 de cada. Cada item de `blocksN1` traz `type`: `auto_input_n1`, `auto_output_n1`, `ai_refused` (recusa da IA) e os itens da fila que não foram enviados, `review_rejected`, `review_expired` e `queue_full` (marco 6, 29/12/2026). O nome `blocksN1` ficou por compatibilidade. Mostram o texto completo, de propósito (é moderação; ver [MODERATION_BOT.md](MODERATION_BOT.md)).
* Itens já decididos ou expirados saem de `pending`, mas continuam no registro de moderação.

### `GET /api/alerts/stream` (SSE)
Conexão aberta; o servidor envia eventos `text/event-stream`. O navegador reconecta sozinho se cair.

| Evento | Dados | Quando |
| :--- | :--- | :--- |
| `hello` | `{ "serverNow": "..." }` | Ao conectar (o front refaz o `GET /api/alerts` para garantir o estado) |
| `queue.new` | o item de `pending` | Chegou um item à fila |
| `queue.done` | `{ "id": "3f9c2a1e-...", "result": "approved" \| "rejected" \| "expired" }` | Decidido (por qualquer aparelho) ou expirado |
| `block.new` | o item de `blocksN1` | Novo bloqueio nível 1 |
| `input.new` | o item de `inputN2` | Novo xingamento comum (`xingamentos`) na entrada. Pedidos com `ofensas` chegam como `queue.new` com `direction: input` |
| `ping` | `{}` a cada 20s | Manter a conexão e detectar queda |

* Os eventos `queue.new`, `block.new` e `input.new` são os que disparam **som e vibração**.
* A recusa da IA e os itens da fila não enviados chegam em `block.new` sempre com `"sound": false`.
* **Exceção para `block.new`:** o som toca só no **primeiro** nível 1 de cada usuário; os seguintes do mesmo usuário ficam **sem som por 1 hora** (configurável). O evento continua chegando e o item aparece na lista normalmente. O evento traz `"sound": true | false`, decidido pelo servidor (ver [MODERATION_BOT.md](MODERATION_BOT.md), seção 4).
* O front mostra "Sem conexão com o bot. Tentando reconectar..." quando o SSE cai ou o `ping` para de chegar por mais de 45s.
* Cada aparelho aberto recebe os mesmos eventos. Se dois decidirem o mesmo item, vale o primeiro.

### `POST /api/alerts/:id/approve`
`direction: output`: envia ao chat a resposta original. `direction: input`: libera o pedido e chama a IA (a resposta passa pelo filtro de saída e pode voltar à fila). `200 { "ok": true }`.

### `POST /api/alerts/:id/reject`
Envia ao chat uma frase de recusa da persona. `200 { "ok": true }`.

### `POST /api/alerts/:id/mark-user`
Botão "Marcar usuário". Registra uma marcação **manual** (tipo `manual`) com o usuário e o texto do item; não pune ninguém. Aceita `{ "note": "opcional" }`. Vale para itens de qualquer lista (fila, bloqueios ou entrada). O registro novo leva `ref` com o id do item marcado. `200 { "ok": true }`.
* O bot **não pune** ninguém: isto só grava o registro para o streamer agir depois, na Twitch.
* Não decide a fila: são ações independentes. Funciona também em itens **já decididos ou expirados** (enquanto o id existir no registro), então nunca devolve `409`. Em um item pendente, o front pode chamar `mark-user` e `reject` em qualquer ordem.

### `GET /api/moderation/user/:nome`
Histórico de um usuário (decisão do streamer, 28/12/2026; entra no MVP). Busca nos arquivos de `data/moderation/` dos últimos 30 dias (a própria retenção), sem diferenciar maiúsculas. Devolve as ocorrências do mais recente para o mais antigo, com os campos do registro (`id`, `ts`, `type`, `category`, `direction`, `request`, `response`, `note`). Itens da fila aparecem uma vez, com o estado final.
* `200 { "user": "fulano", "items": [ ... ] }` (lista vazia se não houver nada).
* Dados só na rede local, com a mesma senha; nada sai do PC.

Erros: as três rotas de ação (`approve`, `reject`, `mark-user`) devolvem `404 not_found` (id inexistente). Só `approve` e `reject` devolvem `409 already_resolved` (o item já foi decidido ou expirou: o front remove o cartão e avisa).

## 6. Controle

### `POST /api/shutdown` (botão "Encerrar bot")
Renomeada de `/api/logout` em 28/12/2026 (decisão do streamer), porque o nome antigo sugeria só deslogar. Esta rota **desliga o bot**. Apaga a sessão do aparelho que pediu (as dos outros aparelhos continuam válidas para quando o bot voltar), grava o que estiver pendente e fecha o bot com código de saída 0 (o supervisor **não** reinicia). Responde `200 { "ok": true }` **antes** de fechar. Depois disso a API deixa de responder, e o front mostra a tela "bot fora do ar".

### `POST /api/report`
Copia `data/stats/` para o clone do repositório privado (`REPORTS_REPO_PATH`), troca por `null` os nomes de quem deu opt-out e faz commit e push. Só `data/stats/`, nunca `data/moderation/`. Detalhes em [STATS_BOT.md](STATS_BOT.md), seção 3.1.
* `503 { "error": "report_not_configured", "detail": "repositório de relatórios não configurado" }` se `REPORTS_REPO_PATH` não existir, não for um repositório git ou ficar dentro da pasta do bot (o front já mostra o botão desabilitado).
* `200 { "ok": true, "sentAt": "2026-12-23T21:40:00Z", "committed": true }`. `committed: false` quando nada mudou desde o último envio (sem commit novo; o push roda mesmo assim, para mandar um commit que tenha ficado para trás).
* `500 { "error": "report_failed", "message": "Falha ao enviar. Veja o terminal do bot.", "detail": "git push recusado (sem acesso ao repositório)" }`
* `409 { "error": "report_busy" }` se já houver um envio em andamento.

**Status do botão** (marco 7, 29/12/2026): o `/api/status` traz `"report": { "configured": true, "reason": null, "lastSentAt": null, "busy": false }`; `reason` é o aviso do botão desativado.

A chamada **espera o fim** do envio (o front mostra "Enviando..." até a resposta). `detail` é um texto curto para a caixinha vermelha; nunca contém caminhos, chaves nem tokens. Envio síncrono confirmado em 28/12/2026.

### 6.1 Configurações (marco 8, ainda não implementado)
Decisão de 30/12/2026. Uma rota por seção da página Configurações ([ROADMAP_BOT.md](ROADMAP_BOT.md), "Configurações"). `<seção>` é `actions` (ações, permissões e cooldowns), `personas`, `messages`, `limits` ou `commands`.
* **`GET /api/config/<seção>`**: devolve o conteúdo atual dos arquivos da seção. Personas trazem só a parte editável do system prompt; as regras base nunca saem pela API. Em `limits`, cada provedor vem com o teto do plano (`providerMax`).
* **`actions`** (etapa 2): `GET` devolve `{ roles: ["todos","inscritos","vips","mods"], actions: [{ id, enabled, cooldownMs, roles }], cooldowns: { userMs, globalPerMinute } }`. O `PUT` recebe o mesmo formato (sem `roles` no topo). Só ações que já existem; o broadcaster não entra no corpo e, se já estiver na lista de uma ação, é mantido. Grava `actions.json`, `permissions.json` e só `cooldowns` no `settings.json`.
* **`personas`** (etapa 3): `GET` devolve `{ default, personas: [{ id, name, properName, emoji, tags, systemPrompt }] }`; o `PUT` recebe o mesmo formato e grava o `personas.json` inteiro (campos extras são descartados). Recusa (`422`): id repetido, padrão inexistente, palavra que chama duas personas, palavra igual a uma palavra-chave de ação, ou remover a persona usada no chat parado (`messages.json > chatIdleFallback`). A regra base dos prompts não sai por esta rota.
* **`messages`** (etapa 4): `GET` devolve `{ messages, personas: [{ id, name, emoji }] }` (as personas servem para a tela mostrar um grupo por persona). O `PUT` recebe `{ messages }` e grava o `messages.json` só com as coleções conhecidas; grupo por persona vazio sai do arquivo (a persona passa a usar a reserva).
* **`limits`** (etapa 5): `GET` devolve `{ providers: [{ id, model, unit, limit, providerMax, thresholdPct, reset }], queue: { maxItems, decisionTimeoutMs } }`. O `PUT` recebe `{ providers: [{ id, limit, thresholdPct }], queue }` e grava só esses campos do `limits.json` e do `settings.json`. `limit` acima de `providerMax`: `422`.
* **`commands-text`** (etapa 7) e **`commands-ai`** (etapa 8): `GET` devolve `{ roles, reserved: ["ignorar","voltar"], actions, personas, commands }`, só com os comandos do tipo da seção. O `PUT` recebe `{ commands: [{ name, enabled, cooldownMs, roles, text }] }` (texto) ou `{ commands: [{ name, enabled, cooldownMs, roles, action, persona }] }` (IA) e grava o `commands.json`, mantendo os comandos do outro tipo. O nome é gravado sem `!` e em minúsculas. Recusa (`422`): nome do opt-out, repetido (entre os dois tipos) ou com caracteres fora de `a-z`, `0-9` e `_`; resposta vazia; ação ou persona inexistente.
* **Ligadas por etapa:** a base (etapa 1) já responde, mas cada seção só existe depois da sua etapa; antes disso, `404 not_found`. Corpo mal formado para a seção: `400 bad_request`.
* **`PUT /api/config/<seção>`**: recebe a seção inteira, valida com as regras do `validate.ts` (incluindo as que cruzam arquivos), grava com segurança (temporário + renomear, com `.bak` da versão anterior) e recarrega.
  * `200 { "ok": true, "savedAt": "..." }`
  * `422 { "error": "invalid_config", "errors": ["..."] }` se a validação falhar. Nada é gravado. As mensagens citam campo e motivo, nunca termos da lista de bloqueio.
* **`GET /api/optout`** e **`DELETE /api/optout/:id`** (etapa 6): `GET` devolve `{ users: [{ id, name }] }` em ordem de nome; `DELETE` remove a pessoa (como se ela tivesse digitado `!voltar`, sem frase no chat) e responde `200 { ok: true }`, ou `404 not_found` se ela não estiver na lista. O arquivo nunca sai do PC; a rota só responde na rede local, como todas as outras.
* A lista de bloqueio e o `.env` não têm rota.

## 7. Resumo das rotas

| Método | Rota | Tela | Auth |
| :--- | :--- | :--- | :--- |
| POST | `/api/login` | Login | Não |
| GET | `/api/session` | Todas | Sim |
| GET | `/api/status` | Todas | Sim |
| GET | `/api/status/stream` | Todas (cabeçalho, SSE) | Sim |
| GET | `/api/sessions` | Dashboard | Sim |
| GET | `/api/stats` | Dashboard | Sim |
| GET | `/api/quota` | Dashboard | Sim |
| GET | `/api/alerts` | Alertas | Sim |
| GET | `/api/alerts/stream` | Alertas | Sim |
| POST | `/api/alerts/:id/approve` | Alertas | Sim |
| POST | `/api/alerts/:id/reject` | Alertas | Sim |
| POST | `/api/alerts/:id/mark-user` | Alertas | Sim |
| GET | `/api/moderation/user/:nome` | Alertas (histórico do usuário) | Sim |
| POST | `/api/shutdown` | Dashboard (Encerrar bot) | Sim |
| POST | `/api/report` | Dashboard | Sim |
| GET/PUT | `/api/config/<seção>` | Configurações (marco 8) | Sim |
| GET | `/api/optout` | Configurações (marco 8) | Sim |
| DELETE | `/api/optout/:id` | Configurações (marco 8) | Sim |

## 8. Códigos de erro

| Status | `error` | Significado |
| :--- | :--- | :--- |
| 400 | `bad_request` | Corpo ou parâmetro mal formado |
| 401 | `invalid_password` | Senha errada (traz `attemptsLeft`) |
| 401 | `no_session` | Sem sessão |
| 401 | `session_expired` | Sessão expirada |
| 403 | `bad_origin` | Origem da requisição não confere |
| 404 | `not_found` | Item ou sessão inexistente |
| 409 | `already_resolved` | Item já decidido ou expirado (só `approve`/`reject`) |
| 409 | `report_busy` | Relatório já em andamento |
| 422 | `invalid_config` | Configuração recusada pela validação (traz `errors`; marco 8) |
| 429 | `locked` | Login bloqueado (traz `retryAfterSec`) |
| 500 | `report_failed` | Falha no envio do relatório |
| 500 | `internal_error` | Erro inesperado |

## 9. Em aberto
* ~~**Horário de reinício das cotas** (`resetsAt`).~~ Resolvido no marco 3 ([ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md), seções 3.1 e 8): o Gemini zera à meia-noite do Pacífico (`resetsAt` = esse horário); a Groq usa janela deslizante de 24 h, sem horário fixo (`resetsAt: null`). O `limits.json` já tem a estrutura final.
* ~~**Envio do relatório:** síncrono ou em segundo plano.~~ Síncrono, decidido em 28/12/2026 (seção 6). As mensagens reais de erro ainda dependem do ambiente de produção.
* **APK futuro:** o login devolveria um token (por exemplo, quando o pedido traz `X-Client: app`). O `EventSource` do navegador não envia cabeçalho `Authorization`; o APK teria de ler o SSE por outro meio ou receber o token por parâmetro. Decidir quando o APK entrar.
* **Ranking de todas as sessões** (além do da sessão escolhida): fora do MVP; se entrar, vira um parâmetro `session=all` em `/api/stats`.
* ~~**Edição de permissões** pelo painel.~~ Definida em 30/12/2026 como parte da página Configurações (seção 6.1, marco 8).
