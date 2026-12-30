# Mensagens Fixas do Bot

Frases prontas, sem chamada de IA. O bot sorteia uma da coleção correspondente. Tema: referências a jogos famosos, em português, no clima do canal.

Variáveis: `{usuario}` (`@` seguido do nome de exibição de quem pediu) e `{segundos}` (tempo restante do cooldown, arredondado para cima).

**Limites de envio** (decisão do streamer, 28/12/2026). Valores em `config/settings.json`; todas as frases deste documento ficam em `config/messages.json`:
| Coleção | Limite |
| :--- | :--- |
| 1. Cooldown e 7. Chat parado | Uma vez por usuário durante a janela **e** teto global de **1 frase a cada 10s**, somando todos os usuários. O excedente é ignorado em silêncio |
| 2a. Cota esgotada | **Aviso global**, não por usuário: uma vez quando a cota acaba; depois, no máximo **1 vez a cada 15 minutos**, só se alguém continuar pedindo. Os demais pedidos são ignorados em silêncio |
| 2b. Falha dos provedores | Uma vez por usuário dentro do **cooldown individual dele (60s)** **e** o teto global de 1 frase a cada 10s |
| 3. Resposta barrada, 4. Recusa e 5. Pedido em análise | Sem teto extra: já são limitadas pela API (5 por minuto) ou pela fila (no máximo 5 itens) |
| 6. Opt-out | Confirmação no máximo **1 vez a cada 5 minutos por usuário** (ver seção 6) |

---

## 1. Cooldown (qualquer uma das três camadas)
Enviada no máximo **uma vez por usuário durante a janela**. Pedidos repetidos são ignorados em silêncio.

1. Game over, {usuario}! Continue? Volto em {segundos}s. 🕹️
2. Rolei 1 no dado, {usuario}: falha crítica. Rolo de novo em {segundos}s. 🎲
3. Salvando o jogo, {usuario}... não desliga o console! Volto em {segundos}s. 💾
4. Barra de stamina vazia, {usuario}. Recarrega em {segundos}s. 🏃
5. Descansando na fogueira, {usuario}. Volto em {segundos}s. 🔥
6. Carregando, {usuario}... {segundos}s. Aproveita e vai tomar uma água. 💧
7. É perigoso ir sozinho, {usuario}, mas eu preciso de {segundos}s de descanso. 🗡️
8. Mana acabou, {usuario}. Poção de mana em {segundos}s. 🧪
9. Passa a vez, {usuario}, Player 2 tá jogando! Volto em {segundos}s. 🎮
10. Aguenta aí, {usuario}: o boss tá na animação de fase 2. Volto em {segundos}s. 👹

## 2. Cota esgotada e falha dos provedores
Separadas em duas coleções (decisão do streamer, 28/12/2026), porque são situações diferentes: a cota esgotada dura até o reset e o bot sabe antes de chamar a API (etapa 7 do fluxo); a falha é momentânea e só é descoberta depois de tentar. Sem `{segundos}`, pois o tempo é desconhecido. Limites de envio na tabela do topo.

### 2a. Cota esgotada (os dois provedores no teto do dia)
1. Game over de verdade: as vidas acabaram. Tentem de novo mais tarde. 💀
2. Sem moedas pra continuar! Insira ficha mais tarde. 🪙
3. You died. Voltei pra última bonfire e ela tá apagada... só reacende mais tarde. 🔥
4. Bateria do portátil zerada. Vou procurar o carregador. 🔋
5. Morri e perdi tudo que carregava. Reviver leva um tempo. ⚰️

### 2b. Falha dos dois provedores (timeout, erro ou `429` momentâneo)
1. Servidor caiu igual lançamento de MMO no dia 1, {usuario}. Fila de login infinita, tenta daqui a pouco. 🖥️
2. Lag brabo, {usuario}! Tô teleportando igual personagem com 999 de ping. Tenta daqui a pouco. 📶
3. Fui mandado de volta pra última fogueira, {usuario}... tenta de novo daqui a pouco. 🔥
4. A IA desconectou no meio da partida, {usuario}. Esperando o host voltar pro lobby. 🎮
5. Tela de loading infinita, {usuario}... a barrinha travou em 99%. Tenta de novo em breve. ⏳

## 3. Resposta barrada pelo filtro de saída
Enviada quando a resposta da IA cai na lista de bloqueio (ver [FILTERS_BOT.md](FILTERS_BOT.md)).

1. Essa fala não passou no controle de qualidade da desenvolvedora, {usuario}. Tenta perguntar de outro jeito. 🛠️
2. Opa, essa resposta foi pro save corrompido, {usuario}. Reformula aí. 💾
3. Conteúdo bloqueado, {usuario}: precisa de DLC pra falar disso. Muda a pergunta aí! 🔒

## 4. Recusa por persona (resposta rejeitada ou expirada na aprovação)
Usada quando o streamer rejeita uma resposta com xingamento ou deixa expirar (ver [MODERATION_BOT.md](MODERATION_BOT.md)). Fica em `config/messages.json`, por persona.

O emoji da persona (🎙️, 🍺, 👴) é posto pelo bot no início da mensagem; não vem escrito nas frases ([SPECS_BOT.md](SPECS_BOT.md), "Como o bot responde").

**Narrador sarcástico** (🎙️)
1. Ah, {usuario}, o narrador recusa a fala: o Siu me xingaria até a próxima geração de consoles.
2. Essa fala foi cortada na edição final, {usuario}. Nem nos extras do Blu-ray ela entra.
3. Nem o roteirista mais ousado assinaria essa fala. Pede outra coisa, {usuario}.
4. Fui proibido de narrar isso, {usuario}. Ordens do Siu, que ainda paga meu contrato.

**NPC de taverna** (🍺)
1. Perdão, viajante {usuario}, essa história eu não conto nem pelo melhor hidromel. O Siu me expulsa da taverna.
2. O taverneiro cobre os ouvidos, {usuario}! Pede outra coisa, aventureiro.
3. Essa fala eu deixo trancada no baú, {usuario}. O Siu tem a chave e não vai gostar.
4. Hoje a taverna não serve esse tipo de palavra. Pergunta de outro jeito, {usuario}.

**Velho rabugento** (👴)
1. Ah, pronto, {usuario}. Lá vem o Siu dizer que eu não posso falar isso. Nunca posso nada nessa live!
2. Eu ia responder, {usuario}, mas o Siu vetou. Tenho idade pra ser avô dele e ele manda em mim!
3. Nem vem, {usuario}! Eu reclamo de tudo, do chat, do jogo, da cadeira... mas disso eu não falo.
4. Resposta vetada, {usuario}. Vai reclamar com o Siu, que eu já tenho problema demais com as minhas costas.

**Genérica (persona sem frases próprias, sem emoji)**
1. Essa resposta eu não posso dar, {usuario}. O Siu não ia gostar.
2. Essa fala ficou de fora, {usuario}. Pergunta de outro jeito.
3. Não vou conseguir responder essa, {usuario}. Tenta outra coisa.

## 5. Pedido em análise (ofensa segurada antes da API)
Enviada quando o pedido contém um termo de `ofensas` (nível 2) e vai para a fila de aprovação antes de chamar a IA (ver [FILTERS_BOT.md](FILTERS_BOT.md)). Uma vez por pedido segurado. Revisada e aprovada pelo streamer (28/12/2026).

1. Opa, {usuario}, esse pedido foi pra análise do Siu. Já volto!
2. Pausa pra checagem, {usuario}: o Siu vai dar uma olhada antes de eu responder.
3. Segura aí, {usuario}, pedido na fila de inspeção. Aguarde o veredito.

## 6. Opt-out
* A mudança na lista **sempre vale na hora**, a cada comando.
* A confirmação no chat sai no máximo 1 vez a cada 5 minutos por usuário: quem alterna sem parar muda de estado, mas não gera spam.
* Comando repetido (`!ignorar` de quem já está na lista, `!voltar` de quem não está): silêncio, nada muda.

* `!ignorar`: Beleza, {usuario}, não vou interagir mais com você. Pra voltar, digite !voltar.
* `!voltar`: Bem-vindo de volta, {usuario}! Pode me chamar quando quiser.

## 7. Chat parado (por persona)
Enviada quando resumo, vibe ou enquete são pedidos, mas o buffer tem menos mensagens recentes que o mínimo da ação ([ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md), seção 8). Sem chamada de IA. Frases por persona, 3 cada. Mesmos limites da coleção 1. Revisada e aprovada pelo streamer (28/12/2026).
* **Sem lista genérica:** se a persona usada não tiver frases próprias de chat parado, o bot usa as do **velho rabugento**, com o emoji 👴 (a frase é dele). Vale só nesta coleção; a persona padrão do bot continua sendo o narrador, e a recusa (coleção 4) continua com a genérica.

**Narrador sarcástico** (🎙️)
1. Ainda não tem história pra contar, {usuario}. O chat acabou de carregar a fase.
2. O documentário de hoje ainda não tem material, {usuario}. Volte quando o chat fizer alguma besteira.
3. Silêncio absoluto, {usuario}. Até o narrador está com sono neste episódio.

**NPC de taverna** (🍺)
1. A taverna ainda está vazia, viajante {usuario}. Volte quando os bardos chegarem.
2. Nenhuma história correu pelas mesas ainda, {usuario}. Pede outra rodada e espera um pouco.
3. Só eu e as canecas por aqui, {usuario}. Deixa a clientela chegar que eu conto tudo.

**Velho rabugento** (👴, também a reserva desta coleção)
1. Ninguém falou nada ainda, {usuario}! Vem me acordar à toa? No meu tempo o chat pelo menos reclamava.
2. Esse chat tá mais parado que fila de banco, {usuario}. Volta quando esse povo abrir a boca!
3. Quer que eu invente assunto, {usuario}? Não vou! Chama de novo quando alguém digitar alguma coisa.

## Edição pela página Configurações (marco 8, etapa 4)
Todas as coleções podem ser editadas na seção Frases da página Configurações: uma frase por linha, com grupos por persona para a recusa e o chat parado (a recusa genérica é a reserva). As mesmas regras da carga valem ao salvar: listas obrigatórias não podem ficar vazias, a recusa genérica é obrigatória e a reserva do chat parado precisa ter frases.
