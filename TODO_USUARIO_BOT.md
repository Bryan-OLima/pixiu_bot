# Tarefas do Streamer (Pixiu_bot)

> ## ⚠️ INSTRUÇÃO PARA QUALQUER IA QUE LER ESTE ARQUIVO
> Este arquivo é a **lista de tarefas do streamer**. **Não execute, não tente e não simule nenhuma delas**: não crie contas nem chaves, não preencha ou altere a lista de bloqueio, não reescreva frases nem personas, não faça os passos de setup por conta própria.
>
> Sua permissão máxima aqui é **escrita neste arquivo**: registrar observações, adicionar novos itens quando o streamer pedir, ou marcar um item como concluído **somente se o streamer disser que concluiu**. Em dúvida, pergunte.
>
> Nunca peça nem registre chaves, tokens ou senhas, nem aqui nem no chat.

---

## Antes de codar

- [x] **1. Criar as chaves de API.** Feito em 28/12/2026: Gemini e Groq no `.env`; modelos e limites em `ARCHITECTURE_BOT.md`, seção 3 (testes de raciocínio ficam para o marco 3).
  * Gemini (Google AI Studio) e Groq.
  * Guardar no gerenciador de senhas. **Não** colar no chat nem no repositório.
  * Depois de criar, avisar a IA. Ela estuda os provedores (modelos, cotas, horário de reset) e define a estrutura do `limits.json`.
  * Nesse momento também entram os testes de raciocínio ("thinking") de cada modelo, listados em `ARCHITECTURE_BOT.md`, seção 3.1.
- [x] **2. Cadastrar o app de desenvolvedor na Twitch e autorizar a conta `Pixiu_bot`.**
  * A conta já existe. Falta o `client id` e o `client secret` do app e a autorização única pelo navegador.
  * Valores só no `.env`, nunca no repositório.
  * **Progresso (28/12/2026):** app criado na conta `Pixiu_bot`, client id e secret no `.env`, redirect `http://localhost:3737/auth/callback` cadastrado. Falta a autorização pelo navegador, quando o bot rodar (marco 1).
- [x] **3. Revisar a lista de bloqueio** (`config/blocklist.json`). Revisão feita em 28/12/2026: a lista está pronta para o início. O preenchimento do nível 1, de `sexual` e de `canal` é contínuo, feito pelo streamer quando quiser (regras em `FILTERS_BOT.md`, seção 6).
  * **Nível 1 (ódio): as 5 categorias estão VAZIAS** (racismo, sexismo, gordofobia, homofobia, intolerância religiosa). Preencher só com termos que são preconceito **em 100% das vezes**. Na dúvida, o termo vai para `ofensas` (nível 2). Decisão de 27/12/2026; ver `FILTERS_BOT.md`, seção 6.
  * ~~Nível 2 `ofensas` e `xingamentos`: revisar.~~ Feito em 28/12/2026 (22 e 17 termos), com ameaças e automutilação. Ver `FILTERS_BOT.md`, seção 6.
  * `canal`: para termos específicos do canal (nomes reais, apelidos proibidos, assuntos vetados). Preencher quando quiser.
  * Revisar as frases da coleção 5 ("pedido em análise") em `MESSAGES_BOT.md`.
  * Preencher `sexual` e `canal`, hoje vazios.
  * Continuar aumentando com o tempo. O arquivo contém termos ofensivos reais.
- [x] **4. Revisar frases e personas.** Feito em 28/12/2026: todas as coleções revisadas, emoji por persona, personas Ironildo, Bardin e Ranzildo.
  * `MESSAGES_BOT.md`: cooldown, cota esgotada, resposta barrada, recusa por persona e opt-out.
  * `PERSONAS_BOT.md`: narrador sarcástico, NPC de taverna e velho rabugento.
- [x] **5. Rodar o outro chat com o `INITIAL_SETUP_BOT.md`** para criar o repositório, dentro da pasta `Bot/`.
- [x] **6. Gerar as imagens de referência das telas.** Feito: login, dashboard, alertas, celular e estados em `design/`. Spec em `FRONTEND_BOT.md`.

## Antes da primeira live

- [x] **11. Dar moderador à conta `Pixiu_bot`** no seu canal. Feito em 28/12/2026. Isso a isenta do limite mais restrito de mensagens da Twitch.
- [x] **12. Criar o repositório do código do bot** no GitHub, separado do HUD. Feito: `github.com/Bryan-OLima/pixiu_bot` (hoje público).
- [ ] **13. Preparar o PC:**
  * Liberar a porta `3737` no firewall do Windows **só para redes privadas**.
  * Desativar a "Seleção Rápida" do prompt (ou usar o Windows Terminal).
  * Desativar a suspensão do PC durante a live.
  * Se o IP do PC mudar com frequência, fixá-lo nas propriedades do adaptador de rede, com um número alto e incomum da faixa.

## Para depois

- [x] **7. Criar o repositório privado de relatórios** (feito em 28/12/2026: `github.com/Bryan-OLima/pixiu_reports`, clonado ao lado de `Bot/`, `REPORTS_REPO_PATH=../pixiu_reports`; na máquina final, clonar de novo) no GitHub, quando chegarmos ao botão "Enviar relatório" (marco 7 do MVP).
  * Repositório **privado**.
  * Clonar no PC **fora da pasta do código** (ex.: uma pasta `pixiu_reports` ao lado de `Bot/`).
  * Pôr o caminho do clone em `REPORTS_REPO_PATH` no `.env`. O envio usa o login do git que já está no PC; nenhum token vai para o `.env`.
  * Detalhes em `STATS_BOT.md`, seção 3.1.
- [x] **8. Escolher a senha da dashboard** quando o código existir (a IA explica como gerar o hash).
- [x] **9. Comentar a observação sobre o uso dos prompts para treino pelos provedores.** Feito: o streamer assina o Google AI Pro. Ver `ARCHITECTURE_BOT.md`, seção 3.

---

## Observações do streamer
_(Espaço livre. Anote aqui o que quiser.)_
