# Configuração Inicial do Repositório (tarefa única, no início do código)

**Para quem executa:** esta tarefa completa a estrutura do repositório do Pixiu_bot **quando o código for começar** (depois de todos os itens de `REVISAO_PLANEJAMENTO.md` estarem resolvidos). Ela é **de uma vez só**: quando terminar, apague este arquivo. **Não escreva código da aplicação** e **não instale dependências**.

---

## 1. O que já existe (não refazer)
Atualizado em 28/12/2026 (item 8 da revisão):
* O repositório já existe e está no GitHub (`github.com/Bryan-OLima/pixiu_bot`, **público** por decisão do streamer: serve de portfólio). Não rode `git init`.
* Na raiz: `CLAUDE.md`, `README.md`, `.gitignore`, `.gitattributes`, `REVISAO_PLANEJAMENTO.md` e `TODO_USUARIO_BOT.md`.
* Pastas: `docs/` (os `.md`), `config/` (só o `blocklist.json`) e `design/` (imagens de referência).
* `REVISAO_PLANEJAMENTO.md` e `TODO_USUARIO_BOT.md` ficam **na raiz**, fora de `docs/`, de propósito: são acompanhamento do projeto, não documentação do bot.

Antes de começar, leia `CLAUDE.md` e, nesta ordem: `docs/SPECS_BOT.md`, `docs/ARCHITECTURE_BOT.md` e `docs/TECH_STACK_BOT.md` (estrutura do repositório na seção 5).

## 2. O que fazer

### 2.1 Criar as pastas
Crie as pastas da seção 5 de `TECH_STACK_BOT.md` que ainda não existem (`src/bot/`, `src/ai/`, `src/moderation/`, `src/stats/`, `src/server/`, `web/`, `scripts/`, `tests/`). Em pastas vazias, coloque um arquivo `.gitkeep`. **Não crie `data/`** no repositório: ela está no `.gitignore` e é criada pelo bot ao rodar.

### 2.2 `.env.example`
Apenas os nomes, sem valores secretos:
```
TWITCH_CLIENT_ID=
TWITCH_CLIENT_SECRET=
TWITCH_CHANNEL=siujoga
BROADCASTER_USER=siujoga
GEMINI_API_KEY=
GROQ_API_KEY=
DASHBOARD_PASSWORD_HASH=
PORT=3737
LOG_LEVEL=info
```
Nunca crie um `.env` com valores reais. Conferir antes se a lista de variáveis em `ARCHITECTURE_BOT.md` (seção 11) mudou.

### 2.3 Commit
Um commit só com a estrutura, seguindo as regras de commit do `CLAUDE.md` (sem assinatura). Push só se o streamer pedir.

## 3. O que NÃO fazer
* Não escrever código nem criar `package.json`, `tsconfig.json` ou arquivos de dependência nesta tarefa.
* Não mover nem renomear `docs/`, `config/`, `design/`, `REVISAO_PLANEJAMENTO.md` ou `TODO_USUARIO_BOT.md`.
* Não alterar o `blocklist.json`.

## 4. Verificação final
- [ ] Pastas iguais à seção 5 de `TECH_STACK_BOT.md`, sem `data/`.
- [ ] `.env.example` criado, sem valores secretos.
- [ ] Nenhum `.env` nem `data/` no commit.
- [ ] **Este arquivo apagado** (`docs/INITIAL_SETUP_BOT.md`).
