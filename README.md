# Pixiu_bot

Bot de chat da Twitch com IA para o canal **siujoga**. Quando é marcado (`@Pixiu_bot`), resume o chat, mede a vibe da live, explica termos, responde perguntas e sugere enquetes, cada resposta no tom de uma persona.

**Stack:** TypeScript sobre Node.js, Twurple (Twitch), Express e SSE, com Gemini Flash-Lite e fallback para a Groq. Sem banco de dados: arquivos JSON/JSONL.

**Estado:** MVP completo (marcos 1 a 7). A especificação está em [`docs/`](docs/), começando por [`docs/SPECS_BOT.md`](docs/SPECS_BOT.md).

> `config/blocklist.json` contém termos ofensivos reais, usados só para filtragem.

---

## Primeiro setup

Passo a passo para rodar o bot num PC novo. Nenhuma chave, token ou senha vai para o repositório: tudo fica no `.env` (que não é versionado) ou em `data/` (também fora do git).

### 1. Instalar o que é preciso

* **Node.js 22 ou mais novo** (recomendado: a versão LTS): https://nodejs.org/
* **Git**: https://git-scm.com/downloads
* Recomendado no Windows: **Windows Terminal** (https://aka.ms/terminal), para evitar que um clique no prompt pause o bot ("Seleção Rápida").

### 2. Baixar o código e instalar as dependências

```sh
git clone https://github.com/Bryan-OLima/pixiu_bot.git Bot
cd Bot
npm install
```

### 3. Criar o `.env`

Copie o modelo e preencha os valores nos próximos passos:

```sh
cp .env.example .env
```

No PowerShell: `Copy-Item .env.example .env`.

### 4. Chave do Gemini (provedor principal)

1. Acesse o **Google AI Studio**: https://aistudio.google.com/apikey
2. Entre com a conta Google e clique em **Create API key**.
3. Cole a chave em `GEMINI_API_KEY=` no `.env`.

Cotas e modelos: https://ai.google.dev/gemini-api/docs/rate-limits (os limites usados pelo bot estão em `config/limits.json`).

### 5. Chave da Groq (fallback)

1. Acesse o **console da Groq**: https://console.groq.com/keys
2. Crie a conta, clique em **Create API Key** e copie a chave (ela só aparece uma vez).
3. Cole em `GROQ_API_KEY=` no `.env`.

Limites do plano gratuito: https://console.groq.com/docs/rate-limits

### 6. App da Twitch (client id e secret)

1. Entre no **console de desenvolvedor da Twitch** com a conta do bot (`Pixiu_bot`): https://dev.twitch.tv/console/apps
   * A conta precisa ter a **autenticação em dois fatores** ativa para criar apps: https://www.twitch.tv/settings/security
2. Clique em **Register Your Application**:
   * **Name:** qualquer nome único (ex.: `pixiu-bot-chat`).
   * **OAuth Redirect URLs:** `http://localhost:3737/auth/callback` (exatamente assim; se mudar a `PORT` do `.env`, mude aqui também).
   * **Category:** Chat Bot.
   * **Client Type:** Confidential.
3. Abra o app criado, copie o **Client ID** para `TWITCH_CLIENT_ID=` e clique em **New Secret** para gerar o **Client Secret**, que vai em `TWITCH_CLIENT_SECRET=`.
4. Confira `TWITCH_CHANNEL` e `BROADCASTER_USER` (o canal da live, `siujoga`).

### 7. Dar moderador ao bot

No chat do seu canal, digite:

```
/mod pixiu_bot
```

Isso isenta o bot do limite mais restrito de mensagens da Twitch.

### 8. Senha da dashboard

```sh
npm run set-password
```

O comando pede a senha (mínimo de 8 caracteres, digitação escondida) e grava só o hash em `DASHBOARD_PASSWORD_HASH` no `.env`. Use o mesmo comando para trocar a senha depois (isso desloga todos os aparelhos).

### 9. Repositório de relatórios (opcional)

Necessário só para o botão **Enviar relatório**.

1. Tenha o repositório **privado** `pixiu_reports` no GitHub (criar: https://github.com/new).
2. Clone **fora da pasta do código**, ao lado de `Bot/`:
   ```sh
   cd ..
   git clone https://github.com/Bryan-OLima/pixiu_reports.git
   ```
3. No `.env`: `REPORTS_REPO_PATH=../pixiu_reports`.
4. O envio usa o login do git que já está no PC (nenhum token vai para o `.env`). Confira que esse login tem acesso de escrita ao repositório: um `git push` manual dentro do clone deve funcionar sem pedir senha. Se pedir, faça o login uma vez pelo Git Credential Manager (vem com o Git para Windows).

Detalhes em [`docs/STATS_BOT.md`](docs/STATS_BOT.md), seção 3.1.

### 10. Primeira execução e autorização da Twitch

```sh
npm start
```

Na primeira vez (sem `data/auth/tokens.json`), o terminal mostra o link `http://localhost:3737/auth/start`:

1. Abra o link numa **janela anônima** do navegador.
2. Entre como **`Pixiu_bot`** (não com a conta do canal) e autorize.
3. O bot confere a conta, grava os tokens em `data/auth/tokens.json` e conecta ao chat. Das próximas vezes não pede de novo.

Se a autorização falhar, confira o client id, o secret e o redirect cadastrado no app. Se a Twitch recusar o token mais tarde, apague `data/auth/tokens.json` e rode de novo.

### 11. Abrir as páginas

* Dashboard: http://localhost:3737/
* Alertas (moderação e fila): http://localhost:3737/alerts

Para abrir no celular na mesma rede, use o IP do PC (ex.: `http://192.168.0.50:3737/`).

### 12. Preparar o PC para a live

* Liberar a porta `3737` no firewall do Windows **só para redes privadas** (necessário apenas para o celular).
* Desativar a suspensão do PC durante a live.
* Se o IP do PC muda com frequência, fixá-lo nas propriedades do adaptador de rede.

---

## Comandos

| Comando | O que faz |
|---|---|
| `npm start` | Compila e roda o bot com o supervisor (reinicia sozinho se cair). |
| `npm run start:once` | Compila e roda uma vez, sem supervisor. |
| `npm test` | Roda os testes (Vitest, sem rede). |
| `npm run typecheck` | Confere os tipos sem gerar arquivos. |
| `npm run set-password` | Define ou troca a senha da dashboard. |
| `npm run probe` | Testa a conexão com os provedores de IA. |

## Onde ficam as coisas

* `config/`: personas, ações, permissões, limites, frases e lista de bloqueio (versionados).
* `.env`: chaves e senha (nunca versionado).
* `data/`: tokens, estatísticas, moderação e opt-out (nunca versionado; `data/moderation/` e `data/optout.json` nunca saem do PC).
