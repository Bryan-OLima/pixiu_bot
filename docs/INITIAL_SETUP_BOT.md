# Configuração Inicial do Repositório (tarefa única)

**Para quem executa:** você vai montar a estrutura inicial do repositório do bot Pixiu_bot. Esta é uma tarefa **de uma vez só**: quando terminar, apague este arquivo. **Não escreva código da aplicação** e **não instale dependências**.

---

## 1. Contexto
Pixiu_bot é um bot de chat da Twitch com IA (Gemini com fallback para Groq), em TypeScript sobre Node.js. Toda a especificação está nos `.md` copiados para este repositório. Leia, nesta ordem, antes de começar:
1. `SPECS_BOT.md`: o que o bot faz.
2. `ARCHITECTURE_BOT.md`: como é construído.
3. `TECH_STACK_BOT.md`: ferramentas escolhidas e **estrutura do repositório (seção 5)**.

## 2. Arquivos recebidos
A pasta `Bot/` já está organizada e **é a raiz do repositório**. Ela contém:
* `docs/`: documentos (`.md`): `ARCHITECTURE_BOT.md`, `FILTERS_BOT.md`, `MESSAGES_BOT.md`, `MODERATION_BOT.md`, `PERSONAS_BOT.md`, `ROADMAP_BOT.md`, `SPECS_BOT.md`, `STATS_BOT.md`, `SUGGESTIONS_BOT.md`, `TECH_STACK_BOT.md`, `FRONTEND_BOT.md`, `API_BOT.md`, `TODO_USUARIO_BOT.md` e este arquivo.
* `design/`: imagens de referência (`login.png`, `dashboard.png`, `dashboard-mobile.png`, `alerts-desktop.png`, `alerts-mobile.png` e `states.png`).
* `config/`: `blocklist.json`.

## 3. O que fazer

### 3.1 Criar a estrutura
Trabalhe **dentro de `Bot/`**. Crie as pastas da seção 5 de `TECH_STACK_BOT.md` que ainda não existem (`src/...`, `web/`, `data/`, `scripts/`, `tests/`). As pastas `docs/`, `config/` e `design/` já existem: não as recrie. Em pastas vazias, coloque um arquivo `.gitkeep`. Não crie arquivos de código.

### 3.2 Arquivos existentes
* **Não mova nem renomeie** nada: `docs/`, `config/` e `design/` já estão no lugar certo.
* **Não edite o conteúdo** de nenhum `.md` nem do `blocklist.json`. Os links entre os `.md` são relativos (as imagens são `../design/...`). Confira se nenhum link está quebrado.

### 3.3 `.gitignore`
```
node_modules/
dist/
coverage/
data/
.env
*.log
```

### 3.4 `.env.example`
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
Nunca crie um `.env` com valores reais.

### 3.5 `README.md`
Curto: o que é o projeto, uma linha sobre o stack e um link para `docs/SPECS_BOT.md`.

### 3.6 `CLAUDE.md` (contexto permanente do repositório)
Crie na raiz, com este conteúdo:
```
# Pixiu_bot

Bot de chat da Twitch com IA. Antes de qualquer mudança, leia docs/SPECS_BOT.md, docs/ARCHITECTURE_BOT.md e docs/TECH_STACK_BOT.md.

Regras:
- TypeScript sobre Node.js, Twurple, Express, SSE. Sem banco de dados: arquivos JSON/JSONL.
- Segredos só no .env (nunca versionado). Nunca imprimir chaves ou tokens em logs.
- data/ nunca vai para o git. data/moderation/ e data/optout.json nunca saem do PC.
- Logs e estatísticas não guardam texto de mensagens do chat. Só o registro de moderação guarda texto.
- config/blocklist.json contém termos ofensivos reais usados só para filtragem. Não alterar sem pedido explícito.
- Quando uma decisão mudar, atualize o .md correspondente em docs/ no mesmo trabalho.
- docs/TODO_USUARIO_BOT.md é a lista de tarefas do streamer: nunca execute essas tarefas. Só escreva nesse arquivo quando o streamer pedir, e só marque algo como concluído se ele disser que concluiu.
```

### 3.7 Git
Rode `git init` e faça um commit inicial só com a estrutura. Não faça push.

## 4. O que NÃO fazer
* Não escrever código nem criar `package.json`, `tsconfig.json` ou arquivos de dependência.
* Não criar os arquivos de configuração além do `blocklist.json` (`actions.json`, `permissions.json`, `refusals.json`, `limits.json` serão criados na fase de código, a partir dos `.md`).
* Não alterar nem "limpar" o `blocklist.json`.

## 5. Verificação final
- [ ] Estrutura de pastas igual à da seção 5 de `TECH_STACK_BOT.md`.
- [ ] Todos os `.md` continuam em `docs/` e as imagens em `design/`.
- [ ] `config/blocklist.json` presente e idêntico ao original.
- [ ] `.gitignore`, `.env.example`, `README.md` e `CLAUDE.md` criados.
- [ ] Links entre os `.md` funcionando.
- [ ] Commit inicial feito, sem `.env` e sem `data/`.
- [ ] **Este arquivo apagado** (`docs/INITIAL_SETUP_BOT.md`).
