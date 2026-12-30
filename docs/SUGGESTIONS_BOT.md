# Sugestões: Bot de Chat com IA

Ideias e alternativas ainda não decididas. Quando uma for aprovada, ela passa para [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md) ou [SPECS_BOT.md](SPECS_BOT.md).

---

## Celular antigo como servidor de IA (laboratório opcional)
* Viável com modelos quantizados leves (ex.: Qwen 2.5 1.5B ou Llama 3.2 1B) via Termux e `llama.cpp`.
* Mais lento (~5–15 tokens/s) e sujeito a aquecimento.
* Recomendado apenas como experimento, não como solução principal.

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
