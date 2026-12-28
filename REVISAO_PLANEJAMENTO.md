# Revisão do Planejamento (Pixiu_bot)

Revisão de todos os documentos em `docs/` e do `config/blocklist.json`, feita em 24/12/2026, antes de começar o código. Aqui estão os buracos encontrados: contradições entre documentos, comportamentos sem regra definida, riscos técnicos e lacunas de escopo.

**Como usar:** cada item tem o problema, onde ele aparece e uma sugestão. Quando o item for resolvido, registre a decisão no `.md` correspondente em `docs/`, marque a caixa aqui e anote a decisão em uma linha. Quando todos estiverem resolvidos, este arquivo pode ser apagado.

Prioridade: 🔴 crítico (vira bug ou retrabalho) · 🟠 regra de comportamento não definida · 🟡 configuração ou risco técnico · 🔵 escopo e processo.

**Ordem sugerida:** itens 1, 2, 3, 9, 6, 8 e 28. O resto pode ser decidido durante a implementação.

---

## 🔴 Críticos

### [x] 1. Estrutura do `blocklist.json` diferente da documentada
* `FILTERS_BOT.md` (seção 4) define a categoria `discriminatorio`, com busca por `trecho`. O JSON real tem `racismo`, `sexismo`, `gordofobia`, `homofobia` e `intolerancia_religiosa`, todas com busca por `palavra`.
* `API_BOT.md` (seção 5) e `MODERATION_BOT.md` (seção 5) usam `discriminatorio` como chave de categoria, que não existe no JSON.
* `FILTERS_BOT.md` (seção 6) e `TODO_USUARIO_BOT.md` dizem que `veado` está no nível 2, à espera de decisão. No JSON, `veado`, `viado`, `veadinho`, `veadao`, `viadinho` e `viadao` **já estão no nível 1** (`homofobia`).
* **Sugestão:** o JSON real é a fonte de verdade. Atualizar `FILTERS_BOT.md`, `API_BOT.md` e `MODERATION_BOT.md` com as chaves reais, e corrigir o texto sobre `veado`.
* **Decisão:** resolvido em 27/12/2026. Ver `docs/FILTERS_BOT.md`, seções 4 e 6.

### [x] 2. Falsos positivos no nível 1 em live de jogo
* Termos do nível 1 que são nomes comuns em jogos: `galinha`, `vaca`, `porco`, `porca`, `macaco`, `cachorra`, `bruxa`, `peppa` (mobs do Minecraft, Donkey Kong, Stardew, Witcher...).
* Efeito: "@Pixiu_bot explica como domar galinha?" é tratado como discurso de ódio. O bot não chama a API, grava registro de moderação e toca o alerta sonoro.
* Regex com falsos positivos:
  * `\bme segue\b` pega frases normais ("o boss me segue").
  * O regex de telefone pega qualquer número de 8 a 10 dígitos (dano, pontuação).
* **Sugestão:** além da revisão termo a termo (já no TODO), criar uma regra de contexto: palavras ambíguas só contam no nível 1 junto de um alvo ("seu macaco", "sua vaca"). Alternativa: rebaixar as ambíguas para o nível 2. Restringir os regex de golpe e de telefone.
* **Decisão:** resolvido em 27/12/2026. Ver `docs/FILTERS_BOT.md`, seções 1, 2 e 6.

### [x] 3. Normalização "leetspeak" quebra os regex do filtro de saída
* `FILTERS_BOT.md` (seção 3) troca `@`→`a`, `0`→`o`, `1`→`i`, `3`→`e` e `$`→`s` **antes** da busca. Depois disso, os regex de e-mail, CPF e telefone nunca casam, porque os dígitos viraram letras e o `@` sumiu.
* Nomes de usuário também passam pelo filtro: no prefixo `@usuario` (estilo `mention`) e nos resumos. Um usuário chamado `merdinha123` manda para a fila de aprovação toda resposta dirigida a ele.
* **Sugestão:** rodar as categorias `regex` sobre o texto original, e as de `palavra`/`trecho` sobre o normalizado. Aplicar o filtro de saída só ao texto gerado pela IA, antes de acrescentar o `@usuario`. Decidir se nomes de usuário entram no buffer enviado à IA.
* **Decisão:** resolvido em 27/12/2026. Ver `docs/FILTERS_BOT.md`, seções 2 e 3.

### [x] 4. Modelos com raciocínio podem devolver respostas vazias
* `maxTokens` está entre 100 e 150. Os modelos da Groq citados (`gpt-oss-120b`, `gpt-oss-20b`, `qwen`) são de raciocínio, e o Gemini Flash também tem "thinking". Nesses modelos, os tokens de raciocínio contam dentro do limite de saída e podem consumir tudo.
* Não está definido o que fazer quando:
  * a resposta vem cortada (`finish_reason: length`);
  * o próprio Gemini bloqueia a resposta pelos filtros de segurança (`finishReason: SAFETY`).
* **Sugestão:** fixar `thinkingBudget: 0` no Gemini e `reasoning_effort: low` (ou modelo sem raciocínio) na Groq. Resposta cortada: enviar até a última frase completa. Bloqueio de segurança: tratar como "resposta barrada" (coleção 3), sem fallback.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/ARCHITECTURE_BOT.md`, seções 3.1 (com testes pendentes ao criar as chaves) e 8.

### [x] 5. Conta de tokens por minuto não se sustenta
* `ARCHITECTURE_BOT.md` (seção 8) estima ~1.650 tokens por resumo de 50 mensagens, supondo mensagens curtas. Uma mensagem da Twitch pode ter até 500 caracteres: 50 mensagens longas dão ~7.000 tokens, e um único resumo estoura os ~8.000 TPM da Groq.
* **Sugestão:** limitar cada mensagem no buffer (por exemplo, 150 caracteres) e refazer a conta com esse teto.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/ARCHITECTURE_BOT.md`, seção 8, e `docs/SPECS_BOT.md` (ações e `config/actions.json`).

### [x] 6. Opt-out e permissão vêm antes do filtro e furam a moderação
* No fluxo do `SPECS_BOT.md` ("Fluxo Técnico"), o opt-out (passo 2) e a permissão (passo 4) vêm antes do filtro de entrada (passo 5).
* Consequências:
  * Quem deu `!ignorar` nunca tem um pedido de nível 1 registrado. Isso contradiz "A moderação continua valendo para quem está na lista".
  * Quem não tem permissão (ex.: não inscrito) também não gera registro. Isso contradiz "Todas as ocorrências são registradas".
  * Um troll escapa do registro dando `!ignorar`.
* Também não está escrito se mensagens comuns do chat (fora de pedidos ao bot) com termo de nível 1 geram registro, ou se só deixam de entrar no buffer.
* **Sugestão:** mover o filtro de nível 1 para logo depois do passo 1 (antes do opt-out e da permissão), só para registrar. Definir explicitamente o que acontece com mensagens comuns do chat.
* **Decisão:** resolvido em 28/12/2026 (o bot só modera quem ele atenderia; o nível 2 desceu para depois dos cooldowns e da cota). Ver `docs/SPECS_BOT.md`, "Fluxo Técnico" e "Opt-out".

### [x] 7. Registro de moderação não sustenta a API
* A API usa `id` (`q_0192`, `m_0431`), `direction` e `flagged`, mas o schema do registro (`MODERATION_BOT.md`, seção 5) não tem nenhum desses campos.
* Faltam valores de `type` para xingamento na entrada (nível 2, a lista `inputN2` da API) e para "fila cheia".
* Se os ids forem contadores em memória, eles se repetem a cada reinício. O `block-user` depende de o id "existir no registro".
* **Sugestão:** acrescentar `id` (único entre sessões, ex.: prefixo da sessão + contador, ou UUID curto), `direction`, `flagged` e os tipos `input_n2` e `queue_full` ao schema.
* **Decisão:** resolvido em 28/12/2026 (id em UUID v4, `stage` unificado em `direction`, duas linhas por item da fila). Ver `docs/MODERATION_BOT.md`, seção 5, e `docs/API_BOT.md`, seção 5.

### [x] 8. Repositório já enviado ao GitHub sem `.gitignore`
* O `docs/INITIAL_SETUP_BOT.md` não foi executado: faltam `.gitignore`, `.env.example`, `README.md`, `CLAUDE.md` e as pastas `src/`, `web/`, `data/`, `scripts/` e `tests/`.
* Mesmo assim, o commit inicial já foi enviado para `github.com/Bryan-OLima/pixiu_bot`, apesar de o setup dizer "não faça push" e de o item 12 do TODO estar desmarcado.
* Riscos:
  * Se o repositório for **público**, os termos ofensivos do blocklist já estão expostos.
  * Sem `.gitignore`, o primeiro `npm start` deixa `data/` e `.env` prontos para serem commitados por engano.
* **Sugestão:** conferir a visibilidade do repositório no GitHub. Executar o setup antes de qualquer código. Atualizar o item 12 do TODO.
* **Decisão:** resolvido em 28/12/2026 (repositório público como portfólio; `.gitignore`, `.gitattributes`, `README.md` e `CLAUDE.md` criados; pastas e `.env.example` ficam para o início do código). Ver `docs/TECH_STACK_BOT.md`, seção 5, e `docs/INITIAL_SETUP_BOT.md`.

---

## 🟠 Regras de comportamento não definidas

### [x] 9. A palavra `como` aciona persona por engano
* "@Pixiu_bot explica como **rpg** funciona" ativa a persona NPC (`rpg` é tag dela). O mesmo vale para "como **velho** joga" e "como **npc** reage".
* `como` é palavra comum em pergunta, e `rpg`, `velho` e `npc` são substantivos comuns.
* **Sugestão:** aceitar a tag só no fim da mensagem, ou só depois de `com`, ou só numa forma fixa ("como narrador", "com raiva"). Revisar as tags para evitar substantivos comuns.
* **Decisão:** resolvido em 28/12/2026 (tag só no fim da mensagem; `rpg` e `velho` mantidas de propósito; pedido de persona retirado do texto enviado à IA). Ver `docs/PERSONAS_BOT.md`, "Escolha da persona".

### [x] 10. Mensagens fixas viram spam no total
* O limite é "uma vez por usuário durante a janela". Com 20 pessoas batendo no cooldown global, saem 20 frases seguidas.
* `!ignorar` e `!voltar` alternados não têm cooldown: o bot responde a cada mensagem.
* Não está definido o que acontece com `!ignorar` vindo de quem já está na lista.
* **Sugestão:** teto global para frases fixas (ex.: no máximo 1 a cada 10s). Cooldown por usuário no opt-out. Repetição do mesmo comando: silêncio.
* **Decisão:** resolvido em 28/12/2026 (teto global de 1 frase a cada 10s para cooldown e cota; confirmação de opt-out no máximo 1 vez a cada 5 min por usuário). Ver `docs/MESSAGES_BOT.md`, "Limites de envio" e seção 6.

### [x] 11. Regras de cooldown incompletas
* Um pedido barrado no cooldown global inicia o cooldown individual?
* Broadcaster e mods ficam isentos de cooldown?
* O cooldown é reservado no **início** do pedido? Sem isso, dois pedidos que chegam durante os até 8s de API furam o limite.
* Pedidos de nível 1 na entrada não passam por cooldown nenhum: um troll pode inundar a página de alertas com sons.
* **Sugestão:** reservar as três camadas no início do pedido e só contar pedidos que passaram. Isentar o broadcaster. Limitar alertas por usuário (ex.: 1 alerta sonoro por usuário a cada minuto, o resto só registrado).
* **Decisão:** resolvido em 28/12/2026 (só pedido aprovado nas três camadas inicia cooldown; reserva antes da IA; broadcaster isento do individual e do por ação; som do nível 1 uma vez por usuário a cada 1h). Ver `docs/ARCHITECTURE_BOT.md`, seção 8, e `docs/MODERATION_BOT.md`, seção 4.

### [x] 12. Janela da frase de cota esgotada
* `MESSAGES_BOT.md` (seção 2) diz "no máximo uma vez por usuário durante a janela", mas não existe cooldown aplicável nesse ponto.
* **Sugestão:** com cota esgotada, avisar o chat uma vez a cada N minutos (global) e ignorar o resto em silêncio.
* **Decisão:** resolvido em 28/12/2026 (coleção 2 separada em 2a, cota esgotada com aviso global a cada 15 min, e 2b, falha dos provedores com janela no cooldown individual). Ver `docs/MESSAGES_BOT.md`, "Limites de envio" e seção 2.

### [x] 13. Falta circuit breaker para o Gemini
* Depois de um `429`, cada pedido seguinte ainda tenta o Gemini e espera até 4s antes de cair para a Groq.
* **Sugestão:** depois de um `429` ou de N timeouts seguidos, marcar o Gemini como indisponível por alguns minutos e ir direto à Groq.
* **Decisão:** resolvido em 28/12/2026 (pausa automática nos dois provedores; `429` → `retry-after` ou 2 min; 3 falhas seguidas → 2 min; os dois em pausa → frase de falha na hora). Ver `docs/ARCHITECTURE_BOT.md`, seção 3.

### [x] 14. Buffer sem mínimo e sem idade máxima
* Logo depois de iniciar, o buffer está vazio. Num chat lento, 50 mensagens podem cobrir horas.
* Sem regra, o resumo sai inventado ou velho, e ainda gasta API.
* **Sugestão:** mínimo de mensagens (ex.: 10) e idade máxima (ex.: 15 min). Abaixo do mínimo, responder com uma frase fixa, sem chamar a API.
* **Decisão:** resolvido em 28/12/2026 (idade máxima de 15 min; mínimo de 8 mensagens no resumo e 5 em vibe/enquete; frase "chat parado" por persona; consome o cooldown). Ver `docs/ARCHITECTURE_BOT.md`, seção 8, e `docs/MESSAGES_BOT.md`, seção 7.

### [x] 15. Regras de interpretação da mensagem
* Marcação no meio da frase ("ei @Pixiu_bot resume"): conta? O que é "depois da marcação"?
* Mais de uma marcação na mesma mensagem.
* Pergunta com mais de 200 caracteres: é cortada ou ignorada?
* O que vai para a IA: a mensagem inteira ou só o texto depois da marcação?
* Palavras-chave dentro de pergunta ("qual o **resumo** do lore de Elden Ring?" vira a ação resumo do chat; "como tá o **clima** em SP?" vira vibe).
* **Decisão:** resolvido em 28/12/2026 (marcação em qualquer posição; ação e persona no texto inteiro antes do corte em 200; resumo/vibe/enquete recebem só o buffer; palavra-chave em pergunta aceita como limitação). Ver `docs/ARCHITECTURE_BOT.md`, seção 7.

### [x] 16. Fila de aprovação
* O que acontece com os itens pendentes ao encerrar ou reiniciar o bot?
* Fila cheia: qual `outcome` é gravado? Alguma frase é enviada ao chat?
* Os `systemPrompt` não dizem "não use palavrões". O rabugento vai xingar, e a maioria dos itens deve expirar enquanto o streamer joga.
* **Sugestão:** pendentes ao encerrar viram `review_expired` sem mensagem ao chat. Fila cheia grava `review_rejected` (ou novo `queue_full`) e envia recusa. Acrescentar "sem palavrões" aos prompts das ações e personas.
* **Decisão:** resolvido em 28/12/2026 (pendentes expiram em silêncio no encerramento e na queda; fila cheia → recusa da persona e `queue_full`; regra base comum em todos os prompts, sem proibir palavrões, mas proibindo ofensas). Ver `docs/MODERATION_BOT.md`, seção 2, e `docs/SPECS_BOT.md`, "Configuração das ações".

### [x] 17. Evento de estatística com um só `error`
* Num fallback há duas falhas possíveis (ex.: Gemini por timeout e Groq por `429`), mas o evento tem um único campo `error`.
* `gemini.calls` conta só eventos com `provider=gemini`. A chamada ao Gemini que falhou antes do fallback **não é contada**, mesmo tendo gastado cota.
* A API não traz erros do Gemini, embora o ROADMAP peça "erros e `429`".
* **Sugestão:** gravar uma lista de tentativas por evento (`attempts: [{provider, error, latencyMs, tokensIn, tokensOut}]`) e calcular tudo a partir dela.
* **Decisão:** resolvido em 28/12/2026 (lista `attempts` por evento, campo `skipped` para a pausa automática, API com `calls`, `errors` e `skipped` por provedor). Ver `docs/STATS_BOT.md`, seção 1, e `docs/API_BOT.md`, seção 4.

### [x] 18. Orçamento diário com unidade errada
* `ARCHITECTURE_BOT.md` (seção 8) fala em "máximo de chamadas por provedor por dia", mas a Groq é limitada por **tokens** por dia (TPD), como a própria `API_BOT.md` mostra.
* Faltam o nome do arquivo do contador diário e o valor de "perto do teto".
* Já em aberto (não é buraco novo): horário de reset de cada provedor e estrutura do `limits.json`.
* **Decisão:** resolvido em 28/12/2026 (unidade por provedor na configuração; toda tentativa conta, tokens estimados quando faltam; perto do teto = 95%; contador em `data/usage.json`, que não zera ao reiniciar; horário de reset continua pendente até as chaves). Ver `docs/ARCHITECTURE_BOT.md`, seção 8.

---

## 🟡 Configuração

### [x] 19. Arquivos de configuração que faltam
`ARCHITECTURE_BOT.md` (seção 11) lista só `actions.json`, `permissions.json`, `blocklist.json`, `refusals.json` e `limits.json`. Não existe arquivo para:
* personas (id, tags, prompt e qual é a padrão);
* coleções de mensagens 1 a 3 e frases de opt-out (só as recusas estão em `refusals.json`);
* parâmetros globais marcados como "configuráveis": janela de 5 palavras, cooldown individual e global, tamanho e timeout da fila, retenção de logs e de moderação, limite de 200 caracteres.
* **Sugestão:** `config/personas.json`, `config/messages.json` e `config/settings.json`.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/ARCHITECTURE_BOT.md`, seção 11.

### [x] 20. Permissões separadas das ações
* `permissions.json` e `actions.json` descrevem as mesmas ações em dois lugares. Não está definido o que acontece se uma ação existir num arquivo e não no outro.
* Papéis válidos divergem: `SPECS_BOT.md` inclui `broadcaster`; `ARCHITECTURE_BOT.md` (seção 6) não.
* **Sugestão:** ou juntar as permissões em `actions.json`, ou definir que ação sem permissão é só do broadcaster. Unificar a lista de papéis.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/ARCHITECTURE_BOT.md`, seção 6.

### [x] 21. Recarga e validação da configuração
* Só o `permissions.json` recarrega ao mudar. Mudar o blocklist no meio da live exige reiniciar, o que perde a fila e abre uma sessão nova.
* Não há validação: um regex inválido no blocklist ou um JSON malformado derruba o bot.
* **Sugestão:** recarregar todos os arquivos de `config/`. Validar ao iniciar e ao recarregar; se o arquivo novo for inválido, manter o anterior e avisar no terminal.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/ARCHITECTURE_BOT.md`, seção 11.

---

## 🟡 Riscos técnicos

### [x] 22. Página `/alerts` por HTTP no celular
* A Wake Lock API (manter a tela ligada) e as notificações do navegador exigem **HTTPS**, que não existe na rede local sem certificado.
* O som só toca depois que alguém toca na tela (regra de autoplay dos navegadores). O iOS não vibra.
* **Sugestão:** botão "ativar som" ao abrir a página. Configurar a tela ligada direto no aparelho. Registrar essas limitações no `FRONTEND_BOT.md`.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/MODERATION_BOT.md`, seções 4 e 6, e `docs/FRONTEND_BOT.md` (página `/alerts`).

### [x] 23. Emotes de terceiros
* Emotes do 7TV, BTTV e FFZ chegam como texto comum ("KEKW", "OMEGALUL"). O filtro de "só emotes" e de spam curto não os detecta sem baixar as listas dessas plataformas.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/FILTERS_BOT.md`, seção 2, e `docs/ROADMAP_BOT.md` (Moderação).

### [x] 24. Shared Chat da Twitch
* Em lives em colaboração, mensagens (e papéis) de outro canal aparecem no chat. Decidir se o bot responde, se elas entram no buffer e quais papéis valem.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/SPECS_BOT.md` (fluxo, etapa 1) e `docs/FILTERS_BOT.md`, seção 2.

### [x] 25. O bot não sabe qual jogo está rodando
* "Explica" e "pergunta" ficam genéricas. O ROADMAP liga o nome do jogo ao HUD.
* **Sugestão:** a API Helix da Twitch dá a categoria e o título da live com o client id e o secret que já serão criados, sem depender do HUD.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/ARCHITECTURE_BOT.md`, seção 7.

### [x] 26. Sessões fragmentadas por quedas
* O nome `AAAA-MM-DD_HHMM` mais o reinício em 5s faz cada queda abrir uma sessão nova, às vezes **no mesmo minuto** (nome de arquivo igual). As estatísticas de uma live ficam espalhadas.
* **Sugestão:** acrescentar segundos ao nome, ou continuar a sessão anterior se o reinício acontecer em poucos minutos.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/STATS_BOT.md`, seção 2.

### [x] 27. IP impresso no terminal
* No Windows com WSL, Hyper-V ou VPN há vários adaptadores de rede. Falta definir qual IP o bot mostra (ou mostrar todos os IPv4 privados).
* **Decisão:** resolvido em 28/12/2026. Ver `docs/TECH_STACK_BOT.md` (terminal) e `docs/FRONTEND_BOT.md` (cabeçalho).

---

## 🔵 Escopo e processo

### [x] 28. O que entra no MVP é contraditório
* `ROADMAP_BOT.md` diz que a dashboard é a "primeira implementação **depois** do MVP".
* `API_BOT.md`, `FRONTEND_BOT.md` e `TECH_STACK_BOT.md` tratam a dashboard como parte da primeira versão. A página `/alerts`, que o MVP precisa por causa da fila de aprovação, divide cabeçalho e login com ela.
* "Próximos Passos" do `SPECS_BOT.md` tem um único item.
* **Sugestão:** escrever a lista do que entra no MVP e uma ordem de implementação em marcos, por exemplo:
  1. Esqueleto, configuração e conexão com a Twitch (só lê o chat).
  2. Interpretador de mensagens e cooldowns, com testes.
  3. Gemini + Groq, respondendo num canal de teste.
  4. Filtros e registro de moderação.
  5. Servidor, login e `/alerts` com a fila de aprovação.
  6. Estatísticas e dashboard.
  7. Botão "Enviar relatório".
* **Decisão:** resolvido em 28/12/2026. Ver `docs/SPECS_BOT.md`, seção "MVP e marcos de implementação".

### [x] 29. Falta um jeito de testar sem ir ao ar
* Canal de teste (ex.: o próprio canal do `Pixiu_bot`) definido por `TWITCH_CHANNEL`.
* Modo "só registrar", que gera a resposta mas não envia ao chat.
* Dados falsos para desenvolver o front sem Twitch nem API.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/TECH_STACK_BOT.md`, seção 4.

### [x] 30. Histórico de moderação e nomes confusos
* O objetivo é "punir depois", mas a única tela mostra a sessão atual (no máximo 50 itens por lista). O histórico de um usuário só pode ser visto abrindo os JSONL à mão.
* "Barrar usuário" não barra ninguém (só registra).
* `POST /api/logout` desliga o bot.
* **Sugestão:** tela ou rota simples de busca por usuário nos últimos 30 dias. Renomear para "Registrar ocorrência" e `POST /api/shutdown`.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/API_BOT.md`, seções 5 e 6, e `docs/MODERATION_BOT.md`, seções 4 e 6.

### [x] 31. Repositório de relatórios
* `data/` está no `.gitignore` do repositório de código. Não está definido onde fica o repositório de relatórios: repositório dentro de outro, clone separado, caminho no `.env`?
* Nomes de quem deu opt-out continuam nos relatórios antigos já enviados.
* Já em aberto (não é buraco novo): envio síncrono ou em segundo plano e mensagens de erro reais.
* **Decisão:** resolvido em 28/12/2026. Ver `docs/STATS_BOT.md`, seção 3.1.
