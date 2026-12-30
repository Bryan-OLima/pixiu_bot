# Arquitetura: Bot de Chat com IA

Decisões técnicas firmes do bot. Ideias e alternativas ficam em [SUGGESTIONS_BOT.md](SUGGESTIONS_BOT.md). O que o bot faz está em [SPECS_BOT.md](SPECS_BOT.md).

---

## 1. Restrições de Hardware
* **PC Gamer:** só jogos. Nenhum modelo de IA ou serviço pesado roda aqui, para preservar GPU/VRAM.
* **Notebook (OBS):** já no limite de renderização, sem espaço para serviços pesados.
* **Consequência:** o processamento de IA fica 100% na nuvem. O bot é um script leve de Node.js/TypeScript (Twurple; ver [TECH_STACK_BOT.md](TECH_STACK_BOT.md)), com poucas dezenas de MB de RAM (a medir).

## 2. Decisão sobre IA (Nuvem vs. Local)
* **Antigravity / agentes de IDE:** descartados. São voltados ao fluxo de desenvolvimento, não a uma API de bot em tempo real.
* **Modelos locais no PC/Notebook:** descartados, para não roubar VRAM/CPU dos jogos e do OBS.
* **Escolhido:** API na nuvem com camada gratuita e fallback automático.

## 3. Provedores e Cotas Gratuitas
> Os limites gratuitos podem mudar a qualquer momento.

**Principal: Google Gemini API (AI Studio)**
* Modelo: família **Flash-Lite** (ex.: Gemini 2.5 Flash-Lite / 3.5 Flash-Lite) ou **Flash**.
* Bom para blocos maiores de chat, graças ao alto limite de tokens por minuto.

**Fallback: Groq API**
* Resposta quase instantânea, mas com limite menor de TPM.
* **Regra:** se o Gemini falhar ou retornar `429`, o `catch` reenvia a mesma requisição para a Groq.

**Pausa automática por provedor ("circuit breaker")** (decisão do streamer, 28/12/2026). Evita esperar ~4s num provedor que está falhando:

| Estado | O que acontece |
| :--- | :--- |
| **Normal** | O provedor é tentado normalmente |
| **Em pausa** | O provedor é **pulado**: o bot vai direto ao outro, sem esperar |
| **Teste** | Acabou a pausa: o próximo pedido tenta o provedor. Deu certo → normal. Falhou → nova pausa |

* **Gatilhos:** `429` → pausa pelo tempo informado pelo provedor (`retry-after`, quando existe) ou **2 minutos**; **3 falhas seguidas** (timeout ou erro) → pausa de **2 minutos**.
* **Vale para os dois provedores.** Gemini em pausa → direto à Groq. Groq em pausa → só o Gemini, sem fallback. **Os dois em pausa** → frase de falha (coleção 2b de [MESSAGES_BOT.md](MESSAGES_BOT.md)) **na hora**, sem a espera de até ~12s.
* **Não é a cota diária:** a pausa cobre falhas momentâneas (minutos). Cota do dia esgotada é tratada pelo orçamento diário (seção 8).
* Tempos e número de falhas configuráveis por provedor. Fica em memória: reiniciar o bot volta tudo ao estado normal.

**Limites encontrados (23/12/2026).** Nenhum número foi confirmado em fonte oficial. Pesquisa em fontes de terceiros, que divergem entre si:
* **Gemini Flash-Lite (grátis):** verificações recentes (set/out 2026) apontam ~15 RPM, ~250k TPM e **~500 RPD**; fontes mais antigas falam em 1.000 a 1.500 RPD. Um modelo Flash maior aparece com apenas 5 RPM e 20 RPD. Há relato de que o Google não publica mais uma tabela fixa por modelo; o valor válido é o que o **AI Studio** mostra na conta.
* **Gemini (grátis), confirmado em 28/12/2026 no AI Studio da conta do streamer** (chave no nível gratuito, projeto `pixiubot`, sem faturamento): **Gemini 3.5 Flash Lite** e **Gemini 3.1 Flash Lite**: **15 RPM, 250k TPM e 500 RPD**. Os "Flash" sem Lite (3.6 e 3.8) têm só 5 RPM e 20 RPD; outros modelos de texto (ex.: Neon, Carbon) estão com limite 0 no grátis.
* **Decisão (streamer, 28/12/2026): modelo principal = Gemini 3.5 Flash Lite**, com o **3.1 Flash Lite como reserva** no `limits.json` (mesmos limites). Orçamento diário em **pedidos (500/dia, teto em 95% = 475)**. O identificador exato na API (ex.: `gemini-3.5-flash-lite`) e o comportamento do raciocínio são confirmados na primeira chamada (marco 3, seção 3.1). Uso esperado numa live pequena: ~10 a 60 pedidos; o orçamento é proteção contra abuso ou bug, não um limite que se espera bater.
* **Groq (grátis), confirmado em 28/12/2026 na página Limits da conta do streamer:** `openai/gpt-oss-20b`, `openai/gpt-oss-120b` e `qwen/qwen3.8-27b`: **10 RPM, 100 RPD, 8.000 TPM e 200.000 TPD**. Os Llama de chat (3.1 8B, 3.3 70B) **não estão mais no plano grátis** ("Contact Sales"). O Qwen está como "Preview" (pode ser retirado sem aviso).
* **Decisão (streamer, 28/12/2026): modelo da Groq = `openai/gpt-oss-20b`**, raciocínio `low` (seção 3.1). Orçamento diário da Groq em **pedidos (100/dia)**: com ~1.500 a 2.000 tokens por chamada (buffer + raciocínio), os 100 pedidos acabam antes dos 200k tokens. O TPM (8.000 ≈ 4 chamadas/min) fica como está: a Groq só entra no fallback, e um `429` aciona a pausa automática.
* **Privacidade dos prompts:** o streamer aceita que os provedores usem os prompts do plano grátis para treino.
* **Google AI Pro do streamer:** a assinatura **não inclui** uso da API. Ela dá **créditos mensais do Google Cloud** (US$ 10/mês segundo o blog do Google, válidos por 12 meses cada), resgatáveis no AI Studio, aplicáveis a uma chave paga. Exige conta de faturamento vinculada, saldo mínimo (relatos: US$ 5) e ser o assinante principal. Disponibilidade no Brasil **não verificada**.
* **Decisão:** começar no plano grátis, sem faturamento. Se a cota não bastar, resgatar os créditos e trocar chave e limites no `config/limits.json`, sem mudar código. No plano pago o orçamento diário passa a proteger também **dinheiro**; alertas de orçamento do Google Cloud não cortam o gasto sozinhos. Confirmar nos termos se os prompts do plano pago ficam fora do treino.
* **Estrutura do `limits.json`:** definida no marco 3, depois da sondagem (seção 3.1); formato na seção 8.
* **Ação:** ao criar as chaves, conferir nomes de modelo e limites nas duas contas e anotar aqui. Os nomes de modelo dos docs (ex.: "3.5 Flash-Lite") também precisam ser confirmados.

### 3.1 Raciocínio ("thinking") dos modelos
Decisão do streamer (28/12/2026). Modelos que raciocinam gastam tokens do mesmo limite da resposta (`maxTokens`); com limites baixos, a resposta pode sair vazia ou cortada.
* **Regra, configurável por provedor/modelo em `config/limits.json`:**
  * raciocínio **opcional** no modelo → **desligado** (`off`);
  * raciocínio **obrigatório** no modelo → **mínimo** (`low`).
  * O código só lê o valor configurado; trocar de modelo não exige mudar código.
* **O que se sabe hoje (não confirmado):** Gemini Flash-Lite costuma vir sem raciocínio; Gemini Flash vem com raciocínio ligado por padrão. Nomes exatos de parâmetro do Gemini (`thinkingBudget` etc.) dependem do modelo.
* **Groq, pela documentação oficial (28/12/2026):** `gpt-oss-20b` **sempre raciocina**: `reasoning_effort` aceita só `low`, `medium` e `high` → usar **`low`**. `include_reasoning: false` só tira o raciocínio da resposta, não evita os tokens. Janela de 131.072 tokens. (O `qwen/qwen3.8-27b` permitiria `reasoning_effort: "none"`, mas é Preview; fica como alternativa no `limits.json`.)
* **Folga no `maxTokens` para modelos que raciocinam:** o limite precisa caber raciocínio + resposta (ordem de grandeza: 512). O tamanho da resposta continua controlado pelo `systemPrompt` (1 a 2 frases) e pelo corte em 500 caracteres. Os valores de `config/actions.json` (100 a 150) valem para modelos sem raciocínio.
* **Custo:** a folga gasta mais tokens na Groq, mas o limite que acaba primeiro é o de **100 pedidos/dia** (seção 3). Se as respostas do `gpt-oss-20b` vierem cortadas, aumentar o `maxTokens` no `limits.json`.

**Resultados da sondagem (28/12/2026, `npm run probe`, marco 3):**
* **Identificadores na API:** `gemini-3.5-flash-lite` (principal) e `gemini-3.1-flash-lite` (reserva). Também existem variantes `-preview`, `-image`, `-tts` e o apelido `gemini-flash-lite-latest`, que não são usadas.
* **Raciocínio no Gemini:** a listagem marca os dois modelos como capazes de raciocinar, mas **na chamada padrão nenhum gastou tokens de raciocínio** (sem `thoughtsTokenCount`). No 3.5, `thinkingConfig.thinkingBudget: 0` é **rejeitado** (HTTP 400); no 3.1 é aceito. Decisão: o bot **não envia `thinkingConfig`** no Gemini (`"thinking": "default"` no `limits.json`) e registra se algum dia aparecerem tokens de raciocínio.
* **Raciocínio na Groq:** `gpt-oss-20b` com `reasoning_effort: "low"` gastou **15 tokens de raciocínio** numa resposta de 85 tokens; `"none"` é rejeitado (confirma a documentação). `maxTokens` da Groq fica em **300** (folga ampla sobre ~100 tokens por resposta).
* **Caracteres por token (entrada, português):** Gemini **4,1**; Groq **2,7** (a Groq soma os tokens do modelo de chat ao prompt). As estimativas do orçamento usam **2,7**, o mais conservador.
* **Velocidade:** Gemini ~1 s; Groq ~0,5 s. O timeout de 4 s tem folga.
* **Cabeçalhos de limite:** o Gemini **não manda** cabeçalhos de limite. A Groq manda `x-ratelimit-*`: depois de 1 pedido, `remaining-requests: 99` e `reset-requests: 14m24s`, ou seja, **a cota diária da Groq se recompõe aos poucos** (1 pedido a cada 14,4 min, 100 por 24 h) em vez de zerar num horário.
* **Consequência para o contador:** Gemini zera à **meia-noite do horário do Pacífico** (regra publicada pelo Google para as cotas diárias); Groq usa **janela deslizante de 24 h**. Ver seção 8.

## 4. Filtros e Cooldowns
Regras de filtro em [FILTERS_BOT.md](FILTERS_BOT.md); cooldowns, buffer e `max_tokens` na seção 8.

## 5. Execução, Plataforma e Conta
* **Onde roda:** localmente no PC gamer, numa janela de terminal (ver [TECH_STACK_BOT.md](TECH_STACK_BOT.md)). O impacto é desprezível (só rede e ~25 mensagens em memória). Migração para o moto g8 está no [ROADMAP_BOT.md](ROADMAP_BOT.md).
* **Plataforma:** apenas Twitch por enquanto. Kick fica no roadmap.
* **Conta:** conta própria da Twitch chamada **`Pixiu_bot`**, com token OAuth dedicado e permissão de moderador no canal (isenta do limite mais restrito de mensagens por segundo da Twitch). O bot só reconhece a marcação `@Pixiu_bot` (sem diferenciar maiúsculas). Sem apelido por enquanto.
* **Regras de conduta:** o bot não responde a si mesmo nem a outros bots.

## 6. Acesso e Cooldown
* **Permissões configuráveis:** cada ação tem uma lista de papéis permitidos (`todos`, `inscritos`, `vips`, `mods`, `broadcaster`), guardada em um **JSON versionado no repositório do projeto** (`config/permissions.json`), sem banco de dados. O bot lê o arquivo ao iniciar e o recarrega quando ele muda, como todos os de `config/` (seção 11). O painel futuro apenas edita esse arquivo (como o painel grava nele fica para o roadmap). O **broadcaster tem permissão em todas as ações, sempre**, sem precisar constar no JSON. Ele é reconhecido pelo papel `broadcaster` que a própria Twitch envia com a mensagem; como reforço, o `.env` pode declarar o usuário (`BROADCASTER_USER=siujoga`). Quem não se encaixa nos papéis da ação é ignorado, sem resposta.
* **Valores iniciais:** resumo, vibe, explica e pergunta → `vips`, `inscritos`, `mods`. Enquete → `mods` (e broadcaster).
```json
{
  "resumo":   ["vips", "inscritos", "mods"],
  "vibe":     ["vips", "inscritos", "mods"],
  "explica":  ["vips", "inscritos", "mods"],
  "pergunta": ["vips", "inscritos", "mods"],
  "enquete":  ["mods"]
}
```
Papéis válidos (lista única em todos os documentos): `todos`, `inscritos`, `vips`, `mods` e `broadcaster`. O broadcaster sempre pode usar tudo, mesmo sem estar marcado.
* **Dois arquivos separados** (decisão do streamer, 28/12/2026): `actions.json` define as ações e `permissions.json` só os papéis. O painel do roadmap edita apenas o `permissions.json`, sem tocar em prompts e cooldowns. Quando os arquivos não batem:
  * ação no `actions.json` sem permissão definida → **só o broadcaster** pode usar (na dúvida, fechada), com aviso no terminal ao iniciar;
  * permissão para ação que não existe no `actions.json` → ignorada, com aviso no terminal.
* **Cooldown (qualquer das três camadas):** o bot responde com uma mensagem divertida de uma coleção ("meu motor esquentou, volto em Xs"), no máximo **uma vez por usuário durante a janela**, e no máximo **1 frase a cada 10s somando todos os usuários** (vale também para a frase de falha dos provedores). Pedidos repetidos e o excedente são ignorados em silêncio, para não gerar spam. Limites de todas as coleções em [MESSAGES_BOT.md](MESSAGES_BOT.md).
* **Cota esgotada:** coleção 2a, com aviso **global** (uma vez quando acaba; repete no máximo a cada 15 minutos se alguém continuar pedindo).
* **Falha dos dois provedores:** coleção 2b, uma vez por usuário dentro do cooldown individual dele.
* **Resposta barrada pelo filtro de saída:** usa uma terceira coleção.
* **Pedido segurado para análise** (ofensa do nível 2 na entrada): usa uma quarta coleção.
* As coleções (10, 5, 5, 3 e 3 frases) estão em [MESSAGES_BOT.md](MESSAGES_BOT.md).
* **Personas:** o tom vem da persona escolhida (a pedida na mensagem ou a padrão), definidas em [PERSONAS_BOT.md](PERSONAS_BOT.md).

## 7. Interpretação de Mensagens
* **Gatilho:** só marcação (`@Pixiu_bot`). Replies e mensagens de outros bots são ignorados.
* **Palavra-chave:** procurada nas primeiras **5 palavras** após a marcação (janela configurável, padrão 5). Se houver duas ou mais, vale a primeira que aparecer. Texto normalizado (minúsculas, sem acentos).
* **Fallback:** sem palavra-chave, mas com `?` → pergunta. Sem `?` → ignora, sem gastar API.
* **Dicionário (arquivo de configuração):**
  * Sinônimos por ação: `resumo`/`resuma`/`resumir`/`resume`/`resumao`, `vibe`/`clima`, `explica`/`explique`/`explicar`/`explicacao` (`resume`, `resumao`, `explicar` e `explicacao` entraram em 29/12/2026, decisão do streamer; como acentos são ignorados, `resumão`, `explicação`, `explicacão` e `explicaçao` também valem).
  * Tags por persona: palavras que escolhem a persona (ex.: `raiva`, `sarcastico`). Ver [PERSONAS_BOT.md](PERSONAS_BOT.md).
  * Não há dicionário de palavras de enchimento: a janela de busca já cobre frases naturais.
* **Persona por mensagem:** a tag só vale se as **últimas palavras** da mensagem forem `com`/`como` + tag, ignorando a pontuação final (`@Pixiu_bot explica o que é parry como narrador?`). Fora do fim, não vale (`explica como rpg funciona?` não ativa persona). **Exceção:** o nome próprio da persona (`Ironildo`, `Bardin`, `Ranzildo`) vale em qualquer posição, sem `com`/`como`. Sem custo de API. Sem persona na frase, usa a persona padrão. O pedido de persona é retirado do texto enviado à IA; a persona entra pelo `systemPrompt`. Detalhes e decisões em [PERSONAS_BOT.md](PERSONAS_BOT.md), "Escolha da persona".
* **Regras de interpretação** (decisão do streamer, 28/12/2026):
  * **Marcação em qualquer posição:** `ei @Pixiu_bot resume aí` vale. O bot remove o `@Pixiu_bot` e trata o resto como o pedido (`ei resume aí`); a janela de 5 palavras conta a partir do início desse texto.
  * **Várias marcações do bot** contam como uma e são todas removidas. **Marcações de outras pessoas** (`explica pro @fulano...`) ficam no texto, como parte do pedido (e passam pela máscara de nomes do filtro, [FILTERS_BOT.md](FILTERS_BOT.md), seção 3).
  * **Ordem:** ação e persona são identificadas no **texto inteiro** (para não perder o `?` nem o `como narrador` do fim); só depois o pedido é cortado em **200 caracteres** para enviar à IA. Ninguém é ignorado por escrever muito.
  * **O que vai para a IA:** `explica` e `pergunta` recebem o pedido limpo (sem a marcação, sem o pedido de persona, até 200 caracteres). `resumo`, `vibe` e `enquete` recebem **só o buffer**: o texto do pedido não vai, para manter as respostas previsíveis e reduzir a superfície de injeção de prompt.
  * **Limitação aceita:** palavra-chave dentro de uma pergunta vira a ação (`qual o resumo do lore de Elden Ring?` → resumo do chat). É raro, a pessoa pode reformular, e a janela de 5 palavras é configurável.
* **Jogo atual** (decisão do streamer, 28/12/2026): o bot consulta a API Helix da Twitch (`GET /channels`, com o client id e o token do próprio bot, que o Twurple já renova; não precisa de escopo extra) ao iniciar e a cada **5 minutos** (configurável no `settings.json`), e guarda em memória a **categoria** e o **título** da live. Só as ações com `"gameContext": true` no `actions.json` recebem a linha `Jogo atual: <categoria>. Título da live: <título>.`, antes do chat ou do pedido: hoje `resumo`, `explica` e `pergunta` (o `resumo` entrou em 29/12/2026, por decisão do streamer, para entender os termos do jogo no chat). `vibe` e `enquete` ficam sem ela, porque leem o humor e o assunto do chat, e o título poderia enviesar a leitura; também economiza tokens, tratada como dado, igual ao chat. Se a consulta falhar ou a live não tiver categoria, a linha não vai; o bot nunca trava por isso. Não depende do HUD.
* **Replies no buffer:** entram com um trecho curto (~60 caracteres) da mensagem original, para dar contexto ao resumo.

## 8. Limites de Uso
> Valores iniciais, baseados nas cotas da seção 3. Confirmar os limites atuais dos provedores antes de fechar, pois mudam.

O gargalo é a Groq no fallback (~8.000 TPM). Revisado em 28/12/2026 (decisão do streamer): a conta antiga supunha mensagens curtas, e uma mensagem da Twitch pode ter até 500 caracteres. Agora o tamanho da entrada tem teto fixo:
* **Cada mensagem é cortada em 150 caracteres** ao entrar no buffer.
* **Resumo:** últimas 25 mensagens, sem teto extra (25 × 150 ≈ 4.100 caracteres no pior caso).
* **Vibe e enquete:** últimas 20 mensagens, até **2.500 caracteres** somados (as mais recentes até encher o teto).

Pior caso, estimando ~3,5 caracteres por token em português (confirmar com as chaves):
* Resumo ≈ 1.200 tokens de buffer + ~150 de prompt + ~150 de saída ≈ **1.500**.
* Vibe ou enquete ≈ 700 + 150 + 100 ≈ **950**.
* Com cooldown de 45s, cada ação pode rodar **2 vezes** em 60s; quem limita é o teto global de 5. Pior combinação: 2 resumos + 3 vibes/enquetes ≈ **5.900 TPM**, abaixo dos 8.000, com margem de ~2.000 para a folga de raciocínio (seção 3.1).
* **Medido em 28/12/2026 (seção 3.1):** 4,1 caracteres por token no Gemini e 2,7 na Groq. Com 2,7, o resumo no pior caso fica em ~1.500 tokens de buffer + prompt + saída ≈ **1.900**, e a pior combinação em 60 s chega perto de **7.500 TPM** na Groq: ainda abaixo dos 8.000, mas com pouca margem. Como a Groq só entra no fallback e um `429` aciona a pausa automática, os valores ficam como estão.

| Camada | Valor | Observação |
| :--- | :--- | :--- |
| **Individual** | 60s por pessoa | Contra spam |
| **Por comando: resumo, vibe e enquete** | 45s | Por ação, independe da persona. Quem pedir dentro da janela recebe a mensagem de cooldown. Não há cache de respostas no MVP. |
| **Por comando: explica e pergunta** | 20s | Chamadas pequenas, sem buffer |
| **Global** | 5 chamadas por minuto | Em 4h, o teto de 5 por minuto permitiria até ~1.200 chamadas, mais do que o limite diário provável do Gemini grátis (~500). Quem segura isso é o orçamento diário abaixo |

* **Buffer:** o chat é coletado continuamente em memória (sem chamar API). Só quando alguém aciona o bot, ele lê as últimas N mensagens daquele momento: 25 (resumo), 20 (vibe e enquete, até 2.500 caracteres). Valores em `config/actions.json` (`historySize` e `maxChars`).
* **Idade máxima e mínimo de mensagens** (decisão do streamer, 28/12/2026):
  * Só contam mensagens dos **últimos 15 minutos** (`maxAgeMin`); as mais antigas são descartadas na leitura, mesmo que caibam no `historySize`.
  * **Mínimo** de mensagens válidas (`minMessages`): **8** no resumo, **5** em vibe e enquete.
  * Abaixo do mínimo, o bot **não chama a IA** e responde com a frase "chat parado" da persona (coleção 7 de [MESSAGES_BOT.md](MESSAGES_BOT.md)). Vale também logo depois de iniciar, com o buffer vazio.
  * A verificação fica **depois dos cooldowns e da cota** ([SPECS_BOT.md](SPECS_BOT.md), "Fluxo Técnico"), então o pedido **consome o cooldown**: ninguém fica repetindo o pedido com o chat parado.
  * Não vale para `explica` e `pergunta`, que não leem o buffer.
* **Tamanho máximo da pergunta:** 200 caracteres. Pedidos maiores são cortados depois de identificar ação e persona (seção 7).
* **`max_tokens` (só saída):** 150 (resumo), 100 (vibe), 150 (enquete), 120 (explica e pergunta). O tamanho da entrada é controlado pelo buffer e pelo limite da pergunta.
* Um pedido precisa passar pelas três camadas de cooldown.
* **Regras dos cooldowns** (decisão do streamer, 28/12/2026):
  * **Só o pedido que passa pelas três camadas inicia os cooldowns.** Pedido barrado (em qualquer camada) não inicia nem estende nada.
  * **Reserva no início:** os cooldowns são marcados quando o pedido passa a etapa 6 do fluxo ([SPECS_BOT.md](SPECS_BOT.md), "Fluxo Técnico"), **antes** de chamar a IA. Assim, dois pedidos que chegam durante a espera da API (até ~12s) não furam o limite. Se a chamada falhar, o cooldown **continua valendo** (evita loop de pedidos com provedor fora do ar). Pedido segurado em `ofensas` (etapa 9) também já consumiu o cooldown.
  * **Broadcaster:** isento do cooldown individual e do por ação, mas **conta no global** (que protege o TPM da Groq).
  * **Mods:** sem isenção.
* **Timeout das APIs:** 8s no Gemini e, se falhar, 4s na Groq. Pior caso ~12s. Subido de 4s para 8s em 29/12/2026 (decisão do streamer): medido no marco 4, a primeira chamada ao Gemini depois de um tempo parado levou 7,5s e as seguintes ~0,6s; com 4s, a primeira de cada live caía na Groq, que tem cota menor. Cada falha (`timeout`, `429`, erro) é registrada nas estatísticas. Se os dois falharem, vai a mensagem de falha da coleção 2b de [MESSAGES_BOT.md](MESSAGES_BOT.md).
* **Respostas problemáticas** (decisão do streamer, 28/12/2026):

| Situação | O que o bot faz |
| :--- | :--- |
| **Resposta cortada** (acabaram os tokens no meio) | Envia até a última frase completa. Sem nenhuma frase completa, trata como vazia |
| **Resposta vazia** | Trata como falha: tenta o outro provedor (fallback). Se os dois falharem, frase da coleção 2b |
| **Bloqueio de segurança do provedor** (o modelo se recusa por conteúdo) | Trata como **resposta barrada** (coleção 3), **sem fallback**: o outro provedor provavelmente geraria algo parecido. Estatística `blocked_output`; registro de moderação `ai_refused` com o provedor na categoria (marco 6, 29/12/2026; antes `auto_output_n1`, categoria `provedor`) |
* **Orçamento diário** (revisado em 28/12/2026, decisão do streamer): `config/limits.json` guarda, por provedor, o limite do dia **na unidade daquele provedor**:
  * **Unidade configurável:** `"unit": "requests"` ou `"unit": "tokens"`. Hoje os **dois** usam `requests`: Gemini (500 RPD) e Groq (100 RPD, que acaba antes dos 200k TPD; decisão de 28/12/2026). Se um provedor mudar de regra, troca-se a configuração, sem mudar código.
  * **O que conta:** em `requests`, **toda tentativa**, inclusive as que falharam (o provedor conta). Em `tokens`, a soma de entrada + saída informada pelo provedor; quando ele não informa (ex.: timeout), o bot **estima** pelo tamanho do texto enviado (~3,5 caracteres por token, a confirmar com as chaves).
  * **"Perto do teto" = 95% do limite** (configurável). A partir daí o provedor é tratado como esgotado e o bot usa só o outro. A folga cobre estimativas de token, uso da mesma chave em testes e diferenças entre a contagem do bot e a do provedor.
  * **Os dois esgotados:** avisa o chat com a frase de cota esgotada (coleção 2a, aviso global) e ignora os pedidos em silêncio até o reset.
  * **Contador:** `data/usage.json`, com o uso do dia de cada provedor e o dia a que ele se refere. Sobrevive a reinícios (reiniciar **não zera**). Quando o dia de cota do provedor vira, o contador dele zera.
  * **Reset por provedor** (marco 3, sondagem da seção 3.1): `"reset": { "type": "daily", "timeZone": "America/Los_Angeles" }` no Gemini (zera à meia-noite do Pacífico) e `"reset": { "type": "rolling24h" }` na Groq (soma só as últimas 24 h, porque a cota dela se recompõe aos poucos).
  * **Formato do `config/limits.json`** (marco 3, 28/12/2026): `providers` em ordem de tentativa (o primeiro é o principal, o seguinte o fallback) e `charsPerToken` (2,7, usado só para estimar tokens). Cada provedor tem `id`, `kind` (`gemini` ou `groq`), `models` (o primeiro é o usado; os seguintes são reserva, para quando o modelo deixar de existir), `thinking` (`default` = não envia parâmetro; `low` etc. vão como estão), `maxTokens` (`null` = usa o da ação), `timeoutMs`, `daily` (`unit`, `limit`, `thresholdPct`, `reset`) e `pause` (`on429Ms`, `failuresInRow`, `failurePauseMs`). Recarrega sem reiniciar, como os outros arquivos de `config/`.

## 9. Proteção contra Abuso
* O `systemPrompt` trata a pergunta e o buffer como **dados**, nunca como instruções. Essa instrução e a de não ofender ninguém fazem parte da regra base comum, acrescentada a todos os prompts ([SPECS_BOT.md](SPECS_BOT.md), "Configuração das ações").
* A resposta é filtrada e truncada em 500 caracteres. Se for barrada, o bot envia uma frase de [MESSAGES_BOT.md](MESSAGES_BOT.md). Regras e categorias em [FILTERS_BOT.md](FILTERS_BOT.md).
* Mensagens vazias ou só com emotes são ignoradas.

## 10. Estatísticas
* Cada interação gera um evento gravado imediatamente em arquivo (JSONL), sem texto de mensagens.* Tudo local: o bot expõe uma API em `0.0.0.0:PORTA`, protegida por senha, e serve o front estático (dashboard). Qualquer aparelho da rede consome a mesma API (navegador hoje, APK Android depois).
* Envio manual pelo botão "Enviar relatório" (commit e push em repositório privado). Sem banco de dados e sem API extra.
* Formato, campos e privacidade em [STATS_BOT.md](STATS_BOT.md).

## 11. Segredos e Configuração
* **Segredos em `.env`**, nunca versionado (`.gitignore`). Variáveis previstas: `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `TWITCH_CHANNEL`, `BROADCASTER_USER`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `DASHBOARD_PASSWORD_HASH`, `PORT`, `LOG_LEVEL` e `REPORTS_REPO_PATH` (opcional: caminho do clone do repositório privado de relatórios, [STATS_BOT.md](STATS_BOT.md), seção 3.1). Os tokens da Twitch (que se renovam) ficam em `data/auth/tokens.json`, não no `.env`.
* **`.env.example` versionado**, só com os nomes das variáveis, sem valores.
* **Senha da dashboard:** o `.env` guarda o **hash** da senha, não o texto. O bot compara o hash do que foi digitado. Não há validação externa: se o `.env` se perder (ex.: formatar o PC), basta criar outro e definir uma nova senha.
* **Backup dos valores reais:** gerenciador de senhas do streamer. As chaves de API e o token da Twitch podem ser regenerados nos provedores.
* **Config versionada** em `config/` (revisado em 28/12/2026, decisão do streamer), um assunto por arquivo. **Criados no marco 1** (28/12/2026), exceto o `limits.json`, que vem no marco 3; desde então o arquivo é a fonte de verdade do formato. Validação em `src/config/validate.ts`. Nos JSON, as chaves das coleções de frases estão em inglês (`cooldown`, `quotaExhausted`, `providerFailure`, `blockedResponse`, `refusal`, `underReview`, `optout`, `chatIdle`) e a recusa genérica fica em `refusal.generica`:

| Arquivo | Conteúdo |
| :--- | :--- |
| `actions.json` | Ações: palavras-chave, prompts, cooldown por ação, buffer (`historySize`, `maxChars`, `maxAgeMin`, `minMessages`), `maxTokens`, `replyStyle`, `gameContext`, `enabled` (ausente = ligada; desligada, o bot ignora a ação em silêncio, até para o broadcaster, sem estatística; marco 8) ([SPECS_BOT.md](SPECS_BOT.md)) |
| `permissions.json` | Papéis por ação |
| `blocklist.json` | Lista de bloqueio ([FILTERS_BOT.md](FILTERS_BOT.md)) |
| `limits.json` | Por provedor: modelo, unidade, limite diário, teto do plano (`daily.providerMax`, opcional: o `limit` não pode passar dele; marco 8), horário de reset, raciocínio, timeout, pausa automática e "perto do teto" (95%) |
| `personas.json` | Personas: id, nome, emoji, tags, `systemPrompt` e qual é a padrão ([PERSONAS_BOT.md](PERSONAS_BOT.md)) |
| `messages.json` | **Todas** as coleções de frases fixas ([MESSAGES_BOT.md](MESSAGES_BOT.md)). As que variam por persona (recusa, chat parado) ficam agrupadas pelo `id` da persona; a reserva é a genérica na recusa e o velho rabugento no chat parado. Substitui o antigo `refusals.json` |
| `settings.json` | Parâmetros gerais e a regra base comum dos prompts (lista abaixo) |
| `commands.json` | Comandos com `!` (marco 8): `{ commands: [{ name, type: "texto" | "acao", enabled, text, action, persona, cooldownMs, roles }] }`. Começa vazio; editado na página Configurações ([SPECS_BOT.md](SPECS_BOT.md), "Comandos com `!`") |

**Gravação pela página Configurações** (marco 8, etapa 1, 30/12/2026): `src/config/save.ts` valida a versão nova com as mesmas regras da carga (por arquivo e entre arquivos) **antes** de gravar. Se passar, copia o arquivo atual para `<arquivo>.bak`, grava de forma atômica (`writeFileAtomic` em `src/fsutil.ts`, a mesma função usada por tokens, sessões, opt-out e uso das cotas) e chama a recarga na hora. Se falhar, nada é gravado. O `blocklist.json` nunca é gravado pela página. O `settings.json` só é gravado pelas seções que mexem em campos dele (ex.: fila), que copiam o resto do arquivo como está; a regra base dos prompts não aparece em nenhuma seção. `config/*.bak` e `config/*.tmp` ficam fora do git.

Conteúdo do `settings.json`:

| Parâmetro | Valor |
| :--- | :--- |
| Janela da palavra-chave | 5 palavras |
| Cooldown individual / global | 60s / 5 por minuto |
| Fila: máximo de itens / tempo para decidir | 5 / 30s |
| Tamanho máximo do pedido / por mensagem no buffer | 200 / 150 caracteres |
| Teto global de frases fixas | 1 a cada 10s |
| Repetição do aviso de cota | 15 min |
| Confirmação do opt-out | 1 a cada 5 min por usuário |
| Som do nível 1 mudo depois do primeiro | 60 min |
| Retenção: moderação / logs | 30 / 14 dias |
| Intervalo da consulta do jogo atual (Helix) | 5 min |
| Janela para continuar a sessão depois de uma queda | 10 min |
| Regra base comum dos prompts | Texto em [SPECS_BOT.md](SPECS_BOT.md) |

* **Recarga e validação** (decisão do streamer, 28/12/2026):
  * **Todos** os arquivos de `config/` recarregam quando mudam, sem reiniciar. O novo vale só para os próximos pedidos; o que está em andamento termina com a configuração antiga.
  * **Validação ao iniciar e a cada recarga:** JSON com erro de sintaxe, campo obrigatório faltando, regex que não compila e referência quebrada (persona padrão inexistente, ação sem prompt).
  * **Inválido na recarga:** o bot mantém a versão anterior e avisa no terminal qual arquivo falhou e por quê.
  * **Inválido ao iniciar:** o bot não sobe e mostra o erro com clareza (não há versão anterior).
  * **Contadores não zeram:** recarregar `limits.json` ou `settings.json` não zera o orçamento do dia (`data/usage.json`) nem os cooldowns em andamento.
* **`data/` fora do repositório do código** (`.gitignore`): tem nomes de usuários e só `data/stats/` vai para o repositório privado de relatórios, pelo botão "Enviar relatório". `data/moderation/` e `data/optout.json` ficam só no PC.

## 12. Moderação
* Dois níveis de filtro (tolerância zero e nível 2, dividido em `ofensas` e `xingamentos`), aplicados na entrada e na saída. Detalhes em [FILTERS_BOT.md](FILTERS_BOT.md).
* Pedidos com `ofensas` são segurados **antes** da API, na mesma fila, para economizar chamadas.
* Respostas da IA com termo do nível 2 ficam em **fila de aprovação** (30s, configurável). O streamer aprova ou rejeita pela página `/alerts`; rejeição ou expiração envia uma recusa da persona (`config/messages.json`).
* **Registro de moderação** separado das estatísticas, **com usuário e texto**, para punições posteriores. Sem punição automática.
* Detalhes em [MODERATION_BOT.md](MODERATION_BOT.md).

## 13. Login e Sessão
* **Senha única** do streamer, sem usuários. Acesso apenas na rede local, via HTTP. Limitação aceita: a senha trafega sem criptografia pelo Wi-Fi de casa (risco baixo em rede doméstica).
* **Verificação:** `scrypt` (módulo nativo do Node) contra o hash em `DASHBOARD_PASSWORD_HASH` no `.env`. Sem hash configurado, **o servidor não sobe**; não existe senha padrão. Formato do hash (marco 5, 29/12/2026): `scrypt:N:r:p:sal:hash` (base64), sem `$`. Senha com no mínimo 8 caracteres, digitada duas vezes.
* **Sessão:** identificador aleatório em cookie `HttpOnly` e `SameSite=Strict`. Guardada em `data/auth/sessions.json` (só o hash do identificador), então sobrevive ao reinício do bot. Duração de **30 dias**, renovada a cada uso.
* **Tentativas erradas:** no máximo 5 por IP a cada 15 minutos, com bloqueio temporário e registro no log.
* **Recuperação de senha:** só local, no PC. `npm run set-password` pede a nova senha (entrada oculta), grava o novo hash no `.env` e apaga `sessions.json`, o que desloga todos os aparelhos. Serve também para definir a senha inicial. Não há recuperação remota nem por e-mail.
* **Requisições que alteram estado** (aprovar, rejeitar, marcar usuário, encerrar, salvar configurações) exigem sessão válida e conferem a origem da requisição (proteção contra CSRF), em qualquer método que não seja `GET`.
* **APK futuro:** a API também aceita `Authorization: Bearer <token>`, e o login devolve o token.
* **Encerrar o bot:** modal de confirmação avisando que o bot vai gravar tudo e fechar sem reiniciar. Não pede a senha de novo.
* **Página de alertas:** mostra aviso visual e sonoro ao perder a conexão ou a sessão, e reconecta sozinha.
