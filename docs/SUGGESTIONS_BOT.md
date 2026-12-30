# Sugestões: Bot de Chat com IA

Ideias e alternativas ainda não decididas. Quando uma for aprovada, ela passa para [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md) ou [SPECS_BOT.md](SPECS_BOT.md).

---

## Celular antigo como servidor de IA (laboratório opcional)
* Viável com modelos quantizados leves (ex.: Qwen 2.5 1.5B ou Llama 3.2 1B) via Termux e `llama.cpp`.
* Mais lento (~5–15 tokens/s) e sujeito a aquecimento.
* Recomendado apenas como experimento, não como solução principal.

---

## Personas com lore, cara e balão na live
Ideia do streamer (30/12/2026): dar vida às personas, com uma história e uma imagem que aparece na live quando alguém interage com elas.

### Lore
* Campo novo `lore` em cada persona do `personas.json`, editável na seção Personas da página Configurações: quem é, de onde veio, manias, bordões e relação com as outras personas.
* **No prompt:** só um **resumo bem curto** (campo `loreShort`, uma ou duas frases), para dar tom sem gastar tokens. A lore inteira não vai para a IA.
* **Comando no chat:** `!<nome da persona>`, como `!ironildo`, `!bardin` e `!ranzildo`. O comando sai do `properName`, então muda junto quando a persona é renomeada ou trocada. Responde um trecho curto da lore com o emoji. A validação precisa recusar um comando de `config/commands.json` com o mesmo nome de uma persona.

### Imagem e balão na live (overlay)
* **Decisão:** overlay próprio do bot. Uma rota nova (ex.: `/overlay`) que o streamer adiciona no OBS como fonte de navegador. A página escuta o bot por SSE.
* Quando uma persona responde, ela entra na tela com a imagem dela e um balão com a fala, que aparece digitando aos poucos. Depois de alguns segundos, ela sai.
* **Variações de imagem por clima:** `falando` (padrão), `rindo`, `irritado` e `pensando`. A ação escolhe a variação: `pensando` enquanto espera a IA, e `irritado` no cooldown ou numa recusa, por exemplo. Se faltar uma variação, usa a imagem `falando`.
* **Segurança:** o balão mostra só o texto que passou pelo filtro de saída, igual ao que foi para o chat. Nada é gravado, então logs e estatísticas continuam sem texto de mensagens. Pedidos barrados ou em análise na fila não aparecem.
* **Migração:** o overlay fica isolado (uma página e um evento SSE), para poder ir depois para outra aplicação, como o HUD do [live-status](https://github.com/Bryan-OLima/live-status) (bloco temporário, F1). O bot só passaria a mandar o mesmo evento para a API do HUD.
* As imagens ficam em `web/assets/personas/<id>/<variação>.png`.

### Imagens: prompts para o Nano Banana
Para manter as imagens parecidas entre si:
1. Gerar primeiro a imagem `falando` de cada persona com o **bloco de estilo** e a **descrição** dela.
2. Gerar as outras variações **mandando a imagem `falando` como referência**, com o bloco de estilo e só a mudança de expressão.
3. Tirar o fundo verde (chroma key) antes de colocar no projeto. O Nano Banana não gera fundo transparente de forma confiável.

**Bloco de estilo (igual em todas):**
> 16-bit pixel art character portrait, chest-up, facing slightly to the right, crisp pixels with no anti-aliasing, limited warm sunset palette (deep brown #1a120d, orange #e8913a, amber #f2b45a, cream #f3e3c8), dark 1px outline, soft pixel shading from the upper left, square 512x512 image, character centered, solid flat pure green background #00FF00, no text, no border, no shadow on the background.

**Descrição de cada persona:**
* **Ironildo (narrador):** a middle-aged nature documentary narrator, neat grey mustache, raised eyebrow with a smug half-smile, tweed jacket with a bow tie, holding a vintage studio microphone.
* **Bardin (NPC de taverna):** a cheerful stout tavern bard and innkeeper, red rosy cheeks, braided brown beard, feathered cap, apron over a medieval tunic, a lute on his back and a foaming wooden mug of ale in hand.
* **Ranzildo (velho rabugento):** a grumpy old man, bald with tufts of white hair on the sides, thick eyebrows in a deep frown, round glasses on the tip of his nose, knitted cardigan, one hand on his aching lower back.

**Variações (com a imagem `falando` como referência):**
> Same character, same outfit, same style, same palette and framing as the reference image. Change only the expression and pose: `<variação>`.

* `falando`: mouth open mid-sentence, one hand gesturing.
* `rindo`: laughing with eyes squeezed shut, head tilted back.
* `irritado`: angry frown, clenched teeth, small pixel steam puff above the head.
* `pensando`: hand on chin, eyes looking up, small pixel "..." above the head.

---

# Integração com o HUD

Ideias para implementar **neste projeto**. Elas usam a API do HUD, mas o código fica no bot. O HUD é outro projeto do streamer: [live-status](https://github.com/Bryan-OLima/live-status). A API dele está descrita no README de lá (seção "Integração com o bot").

A numeração é compartilhada com as sugestões do live-status (`SUGGESTIONS_HUD.md` e `SUGGESTIONS_OTHER.md`, no repositório dele). Por isso faltam números aqui (#1, #2, #4…): esses itens são do HUD. Os fundamentos **F1–F3** e os itens citados como "(HUD)", como #2 e #23, estão definidos lá.

## Interação com o HUD

### 3. Objetivo coletivo com pontos do canal
* Meta coletiva da live alimentada por **resgates de pontos do canal** (ex.: "Força para o boss: 3.200 / 10.000 pontos").
* O bot escuta os resgates (Twitch EventSub) e atualiza um bloco de barra de progresso no HUD; ao completar, dispara uma recompensa.
* Depende de F1 e do tipo "barra de progresso" (#2, HUD).

### 5. Enquetes e palpites no overlay
* O resultado da enquete aparece como **bloco temporário** no HUD (ex.: `Vai passar do Lynel? SIM 70% · NÃO 30%`), atualizando ao vivo e sumindo ao encerrar.
* Palpites ligados ao contador: "quantas mortes até o boss?". Quando a meta for concluída, o bot anuncia quem chegou mais perto.
* Depende de F1 e F2.

### 6. O chat altera o jogo (desafios)
* Viewers resgatam desafios com pontos do canal (ex.: "sem curar por 5 min", "só espada de madeira").
* O bot cria um **bloco temporário com contagem regressiva** no HUD, que some ao terminar.
* Depende de F1.

### 7. Comandos de chat para moderadores
* Comandos exclusivos para mods (`!jogo`, `!mortes`), com o bot chamando a API local do HUD.

### 11. Narrador de mortes
* A cada `mortes.add` no HUD, o bot gera uma frase com IA usando as personas que já tem (ex.: "Narrador sarcástico", "Velho rabugento") e manda no chat.
* Opcional: a frase também aparece por alguns segundos no HUD (F1).
* Depende de F2.

## Chat e IA

### 8. Mensagens rotativas
* Recados periódicos no chat (ex.: "Siga no Insta", "Discord: link", "Use !contexto"), com intervalo configurável e sem repetir em sequência.
* Opcional: também aparecer num slot rotativo do HUD.

### 9. `!contexto` para quem chega
* O bot junta o estado do HUD (jogo, meta, contadores) com o histórico da sessão e pede ao Gemini um resumo curto. Ex.: "Tá no Zelda há 1h, tentando derrotar o Lynel, já morreu 14 vezes."
* Depende de F3.

### 10. `!dica` sem spoiler
* Dica sem spoiler para o ponto atual do jogo, usando o jogo e a meta do HUD como contexto para a IA.
* Com cooldown para não estragar o desafio.

### 12. Resumo para moderadores
* Comando exclusivo para mods: o bot resume quem está causando problema e o que já foi decidido (avisos, timeouts).

## Comunidade

### 13. Recompensa por presença
* Contagem de lives seguidas por viewer, com selos de presença.
* Boas-vindas personalizadas: "Terceira live seguida do mari_souls! 🔥".
* Pode alimentar o mural (#23, HUD) e o ranking de "melhores amigos".

### 14. Votação do próximo jogo
* Backlog de jogos votado pelo chat, com o resultado num bloco temporário do HUD (F1).
* O vencedor já vira o bloco "Jogo" da próxima live.

### 15. Mini-game no chat durante a pausa
* Enquanto a tela de pausa estiver no ar, o bot roda um quiz rápido sobre o jogo atual, com perguntas geradas pela IA e pontuação.

### 16. Clube do jogo
* Viewers que também jogam o jogo atual se registram com `!tambemjogo`; o bot os conecta no Discord (cargo ou canal por jogo).

## Histórico e conquistas

### 17. Histórico por jogo entre lives
* Totais acumulados por jogo. Ex.: `!stats zelda`; no HUD, `Mortes: 14 (total: 203)`.
* Usa o histórico exposto pelo HUD (F3).

### 18. Conquistas do canal
* Marcos desbloqueáveis: "100 mortes no mesmo jogo", "primeira live no Switch 2", "boss na primeira tentativa".
* Ao desbloquear, o bot anuncia no chat e dispara um pop-up pixel no HUD.
* Depende de F2, F3 e #17. Os detalhes do pop-up ficam na documentação do live-status.

---

# Integração com o blog

O blog do canal é outro projeto do streamer: [live-blogds](https://github.com/Bryan-OLima/live-blogds). Hoje ele tem uma área de administração própria, a **Mesa do Siu**, que salva tudo no `localStorage` do navegador. A decisão é **levar a Mesa do Siu para a dashboard deste projeto**: o streamer administra o blog pela dashboard do bot, e o blog passa a só ler e mostrar os dados. Os itens desta seção usam o prefixo **B** (B1–B4) para não colidir com a numeração compartilhada com o live-status. As anotações do lado do blog estão em `docs/IDEIAS.md`, no repositório dele.

## O que a Mesa do Siu faz hoje (e viria para a dashboard)

### B1. Agenda da semana
* Dias, horários, jogo, console e nota rápida de cada live. Ao salvar, o blog cria um post de aviso.
* Combina com o `!agenda` do bot, que passaria a ler a mesma agenda.

### B2. Publicação no blog
* Categoria, jogo, título e texto, com prévia de como fica no blog. Hoje o blog também simula o envio para o Discord.

### B3. Conquistas e canhotos das lives
* Nova conquista do canal (combina com #18) e novo canhoto de live (data, duração, jogos, destaque).

### B4. Zerados e fila de aprovação
* Registro dos jogos zerados pelo Siu: jogo, console, data, horas, nota (1–5), tag (`zerado`, `100` ou `limbado`) e comentário.
* **Fila de aprovação** dos zerados que a comunidade envia pelo blog ("Enviar meu zerado"), com Aprovar e Rejeitar. Encaixa na aba **ALERTAS**, ao lado da fila de aprovação de respostas, ou numa aba própria.
* A imagem do jogo nos cards viria de uma API de jogos (SteamGridDB, IGDB ou RAWG, ainda a escolher). A busca passaria pelo servidor do bot, que guarda a chave no `.env`.

## Pontos para decidir

* **Armazenamento**: este projeto não usa banco de dados, só arquivos JSON/JSONL em `data/`. Os dados do blog seguiriam esse padrão ou ficariam num serviço separado? As anotações do blog citam um banco, mas isso ainda não está decidido.
* **Como o blog lê os dados**: o blog é um site estático. Ele precisa de um endereço público com os dados publicados, porque a dashboard roda no PC do streamer, na rede local.
* **Envios da comunidade**: um endpoint público para receber os pedidos de zerados, com limite contra spam e um jeito de identificar quem envia (só o @ digitado ou login com Twitch/Discord).
* **Login**: a dashboard já tem login, então a Mesa ganha proteção que hoje não tem no blog.
