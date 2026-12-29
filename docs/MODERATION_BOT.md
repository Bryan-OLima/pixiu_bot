# Moderação, Alertas e Aprovação

Como o bot lida com conteúdo problemático e como o streamer decide. Níveis e listas em [FILTERS_BOT.md](FILTERS_BOT.md).

---

## 1. Princípio
O bot **nunca pune ninguém**. Ele barra, avisa e **registra**. Qualquer punição (timeout, ban) é decisão do streamer e da moderação do canal, feita na Twitch, com base nos registros.

## 2. Fila de aprovação (nível 2 na saída)
Quando a resposta da IA contém termo do nível 2 (`ofensas` ou `xingamentos`):
1. A resposta já foi gerada (a chamada de API já foi gasta). Ela **não vai ao chat**; entra em uma fila de aprovação.
2. A página de alertas mostra o pedido, quem pediu, a ação, a persona e a resposta gerada.
3. O streamer escolhe:
   * **Aprovar:** a resposta original vai ao chat.
   * **Rejeitar:** vai ao chat uma **mensagem de recusa da persona** (ver seção 3), e o caso é registrado como `review_rejected`.
4. **Sem decisão em 30s** (configurável): expira, é tratada como rejeição (mensagem de recusa) e registrada como `review_expired`.
5. **Limite da fila:** no máximo 5 itens pendentes (configurável). Acima disso, o item novo é recusado na hora: vai ao chat a **recusa da persona** (seção 3), e o caso é registrado como `queue_full` (registro de moderação e estatística). Vale para os dois tipos de item (resposta da IA e pedido com `ofensas`).
6. Os cooldowns continuam valendo enquanto o item espera.
7. **Encerramento e queda** (decisão do streamer, 28/12/2026): itens pendentes nunca voltam para a fila (o pedido perdeu o contexto).
   * **Encerramento** (botão "Encerrar bot" ou `Ctrl+C`): os pendentes são gravados como `review_expired`, **sem mensagem no chat**.
   * **Queda** (reinício automático): ao iniciar, o bot procura no registro da sessão anterior itens `review_pending` sem decisão e grava `review_expired` para eles, também em silêncio.

Na **mensagem do usuário** (entrada), depende do grupo do nível 2 ([FILTERS_BOT.md](FILTERS_BOT.md), seção 1):
* **`xingamentos`:** nada é segurado. O bot responde normalmente e o caso aparece só como alerta.
* **`ofensas`:** o **pedido** entra na mesma fila **antes** de chamar a IA, e o bot avisa no chat que ele foi para análise (coleção 5 de [MESSAGES_BOT.md](MESSAGES_BOT.md)). A página mostra o pedido (ainda sem resposta). **Aprovar** chama a IA; a resposta passa pelo filtro de saída normalmente e pode voltar à fila se trouxer termo do nível 2. **Rejeitar** ou expirar envia a recusa da persona, sem gastar API. Os mesmos limites (30s, 5 itens) valem para os dois tipos de item.

**Comandos no terminal** (decisão do streamer, 29/12/2026; marco 4, até a página `/alerts` do marco 5): com o bot rodando, digitar no terminal `fila` (mostra os itens com pedido, resposta, termos e tempo restante), `aprovar N`, `rejeitar N` ou `ajuda`. O texto dos itens aparece **só na tela**, quando pedido; nunca vai para `data/logs/`. Quando um item entra na fila, o log mostra só o número, o tipo e a categoria. A página `/alerts` vai usar a mesma fila.

## 3. Mensagens de recusa por persona
Em `config/messages.json`, uma lista de frases **por persona** (a chave é o `Id` da persona, definido em [PERSONAS_BOT.md](PERSONAS_BOT.md)), sorteadas na recusa ou expiração. Se a persona não tiver frases, usa-se a recusa genérica. As frases estão em [MESSAGES_BOT.md](MESSAGES_BOT.md), seção 4. Variável: `{usuario}`.

## 4. Página de alertas
Página própria, servida pelo bot (`http://IP:PORTA/alerts`), com a mesma senha da dashboard.
* Aberta no PC ou no celular, como uma página comum. **Sem exigência de tela ligada** (sem Wake Lock): a tela segue o próprio aparelho (decisão do streamer, 28/12/2026).
* Tempo real, com aviso sonoro e vibração (onde o aparelho suportar) quando chega algo novo.
* **Botão "Ativar som"** ao abrir a página: os navegadores bloqueiam áudio até um toque na página. Enquanto ninguém tocar, aparece a faixa "som desativado".
* Sem notificações do navegador e sem HTTPS na primeira versão (acesso por `http://IP:PORTA` na rede local).
* **Som do nível 1 uma vez por usuário a cada 1 hora** (decisão do streamer, 28/12/2026; configurável). O primeiro nível 1 de um usuário apita; os seguintes, na 1 hora seguinte, chegam **sem som**. Nada mais muda: o bot continua atendendo a pessoa normalmente, os pedidos de nível 1 continuam barrados em silêncio e **todos são registrados**. É só para evitar spam de alerta. Fica em memória: reiniciar o bot zera o prazo.
* Lista: fila de aprovação, bloqueios (nível 1 automático, recusa da IA e itens da fila rejeitados, expirados ou recusados por fila cheia), xingamentos comuns na entrada e ocorrências recentes.
* Botões: **Aprovar**, **Rejeitar** e **Marcar usuário**.
* Limitação: só avisa enquanto a página está aberta.
* **Histórico do usuário** (decisão do streamer, 28/12/2026; entra no MVP): clicar no nome de um usuário abre um painel com as ocorrências dele nos últimos 30 dias (data, tipo, categoria, texto e observação), do mais recente para o mais antigo. Rota `GET /api/moderation/user/:nome` ([API_BOT.md](API_BOT.md)). Mesma senha, só na rede local; os dados não saem do PC.

## 5. Registro de moderação
Arquivo **separado das estatísticas**: `data/moderation/AAAA-MM-DD_HHMMSS.jsonl` (mesmo nome e mesma regra de continuação de sessão das estatísticas, [STATS_BOT.md](STATS_BOT.md), seção 2), uma linha por ocorrência. O arquivo **só recebe linhas novas** (append); nada é reescrito. Schema revisado em 28/12/2026 (decisão do streamer).

| Campo | Exemplo | Observação |
| :--- | :--- | :--- |
| `id` | `3f9c2a1e-7b4d-4c8e-9a21-5d6e0f1b2c3d` | **UUID v4**, único entre sessões. É o mesmo id usado pela API. Não leva prefixo nem sessão: o `type` diz o que o item é e o `ts` diz quando |
| `ts` | `2026-12-28T21:04:12Z` | |
| `user` | `fulano` | |
| `type` | ver lista abaixo | |
| `direction` | `input` / `output` | Entrada (pedido do usuário) ou saída (resposta da IA) |
| `category` | Chave da categoria no `config/blocklist.json` (`ameacas`, `ofensas`, `xingamentos`, ...) ou `provedor`, quando o próprio modelo se recusou por segurança ([ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md), seção 8) | |
| `flagged` | `["viado"]` | Termos que causaram o item (destaque na página de alertas) |
| `action` / `persona` | `pergunta` / `narrador` | |
| `request` | Texto que o usuário enviou ao bot | |
| `response` | Resposta gerada pela IA, ou `null` | `null` quando não houve chamada (entrada) |
| `ref` | id do item marcado | Só no tipo `manual` |
| `note` | observação opcional | Só no tipo `manual` |

**Tipos (`type`):**
| Tipo | Quando |
| :--- | :--- |
| `auto_input_n1` | Pedido barrado pelo nível 1 |
| `auto_output_n1` | Resposta barrada pelo nível 1 |
| `ai_refused` | O próprio provedor recusou responder por segurança. Guarda o pedido; a categoria é o provedor. Aparece em "Bloqueios (recentes)" com a etiqueta IA, **sem som** (é para acompanhar tentativas de forçar o bot e falsos positivos). Marco 6, 29/12/2026 |
| `input_n2` | Pedido com `xingamentos` (só alerta) |
| `review_pending` | Item entrou na fila de aprovação |
| `review_approved` / `review_rejected` / `review_expired` | Decisão de um item da fila |
| `queue_full` | Fila cheia: item recusado na hora |
| `manual` | Marcação manual pela página de alertas (botão "Marcar usuário") |

* **Ciclo de vida de um item da fila:** duas linhas com o **mesmo `id`**: `review_pending` ao entrar e uma de `review_approved`, `review_rejected` ou `review_expired` na decisão. O estado da fila é reconstruído lendo o arquivo: item com `review_pending` sem decisão está pendente. Assim nada se perde se o bot cair.
* **Busca por id:** os itens da sessão atual ficam em memória. Para itens antigos (ex.: "Marcar usuário" num item de outra sessão), o bot procura nos arquivos de `data/moderation/`. O custo é desprezível (30 dias de arquivos pequenos).
* Os campos `decision` e `text` da versão anterior foram removidos: repetiam o `type` e o `request`/`response`.

* **Guarda o texto**, de propósito: é a prova para punir depois. É uma exceção à regra de "sem texto" das estatísticas, que continuam sem texto ([STATS_BOT.md](STATS_BOT.md)).
* **Retenção de 30 dias** (configurável): registros mais antigos são apagados automaticamente. O histórico das punições aplicadas fica na própria Twitch.
* **Fica só no PC.** Não entra no botão "Enviar relatório" nem em nenhum repositório (`data/` no `.gitignore`). Assim o prazo de retenção vale de verdade, sem cópia no histórico do git. O custo é perder o registro se o PC for formatado.
* Aprovações também são registradas (`review_approved`), para ter o histórico completo do que passou pela fila.

## 6. Marcar usuário manualmente
Cada item da página de alertas tem o botão **Marcar usuário** (antes "Barrar usuário"; renomeado em 28/12/2026 para não parecer punição). Ele **não pune nem bane**: só grava um registro `manual` com o usuário, o texto do item e uma observação opcional, para a moderação do canal decidir depois, na Twitch. Ver o chat ao vivo para marcar qualquer mensagem fica no [ROADMAP_BOT.md](ROADMAP_BOT.md).

## 7. Dois arquivos com o nome do usuário
* **Estatísticas:** nome só para o ranking de quem mais fala com o bot.
* **Moderação:** nome e texto, para punições.

Finalidades diferentes, arquivos diferentes.

## 8. Decisão: moderação nunca sobe para o git
O botão "Enviar relatório" faz commit no git, e o texto apagado continuaria no histórico. Por isso só `data/stats/` é enviada (ver [STATS_BOT.md](STATS_BOT.md)); `data/moderation/` fica local.
