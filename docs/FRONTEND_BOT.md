# Front-end do Bot (Dashboard, Alertas e Login)

Documento para quem for implementar o front-end. Ele descreve as telas a partir das imagens de referência e liga cada elemento aos dados reais. **Em caso de dúvida entre a imagem e este texto, vale este texto.** Onde a imagem diverge do que foi decidido, a seção 6 diz como corrigir.

Imagens de referência (em `design/`, na raiz do repositório, ao lado de `docs/`):
* [design/login.png](../design/login.png)
* [design/dashboard.png](../design/dashboard.png)
* [design/dashboard-mobile.png](../design/dashboard-mobile.png)
* [design/alerts-desktop.png](../design/alerts-desktop.png)
* [design/alerts-mobile.png](../design/alerts-mobile.png) (inclui, à direita, o estado "sem conexão")
* [design/states.png](../design/states.png) (erros do login, modal de encerrar e retorno do "Enviar relatório")

Contexto: [STATS_BOT.md](STATS_BOT.md) (dados), [MODERATION_BOT.md](MODERATION_BOT.md) (alertas), [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md) seção 13 (login) e [TECH_STACK_BOT.md](TECH_STACK_BOT.md) (HTML, CSS e JavaScript simples, sem framework, servido pelo Express).

---

## 1. Estilo visual
* Pixel art de entardecer: fundo marrom bem escuro, tons de laranja e âmbar, céu em degradê (roxo para laranja) no topo, fonte monoespaçada.
* Cada bloco é uma "janela" com moldura pixelada e barra de título. **Os botões de minimizar, maximizar e fechar são só decoração: não fazem nada.**
* Cores, espaçamentos e fonte devem ser tirados das imagens de referência.
* Sem bibliotecas de gráfico pesadas: barras, rosca e linha do tempo em SVG ou CSS, no mesmo estilo pixelado.
* O avatar do cabeçalho e do login é um arquivo do repositório, `web/assets/avatar.png`, fornecido pelo streamer. Sem o arquivo, as páginas mostram um quadrado com "P" (marco 5, 29/12/2026).

## 2. Login
* Janela centralizada: avatar, título "Acesso ao pixiu_bot", campo **Senha**, botão **Entrar** e o link **Redefinir senha**.
* **Redefinir senha** não redefine nada pela web: mostra (ou deixa visível) a caixa "Para redefinir, rode `npm run set-password` no PC do bot." Recuperação só local, conforme a arquitetura.
* Estados (imagem [design/states.png](../design/states.png), linha de cima):
  * **Senha errada:** campo com borda vermelha e a mensagem "Senha incorreta. Restam N tentativas." (5 por IP em 15 min).
  * **Bloqueado:** faixa vermelha no topo "Muitas tentativas. Tente de novo em MM:SS." com contador regressivo; campo e botão Entrar desabilitados; o link e a nota de redefinir continuam visíveis. Ao zerar, o formulário volta a funcionar sozinho.
  * **Sessão expirada:** faixa âmbar "Sua sessão expirou. Entre novamente." acima do campo.
* Sessão de 30 dias, sem opção "lembrar de mim".

## 3. Dashboard

### 3.1 Cabeçalho
* Avatar, nome **PIXIU_BOT** e chips: `Canal: <TWITCH_CHANNEL>`, `Twitch: OK`, `Gemini: OK`, `Groq: OK`, `Uptime` e o endereço de rede (o primeiro da lista impressa no terminal; ver [TECH_STACK_BOT.md](TECH_STACK_BOT.md)).
* **Chips de conexão** (decisão do streamer, 29/12/2026; antes eram só ilustrativos). O motivo vai no lugar do "OK", e passar o mouse mostra o detalhe (horário e fim da pausa). O fundo fica no tom do estado, com o texto e a bolinha na cor dele, como o verde da imagem.
  * **Twitch:** verde `Twitch: OK` quando conectado; vermelho `Twitch: caiu` quando a conexão cai ou a autenticação falha, até reconectar.
  * **Gemini e Groq:** verde `OK`. Amarelo quando a última tentativa falhou (no Gemini, o pedido foi para o fallback), com o motivo: `429`, `timeout`, `erro` ou `vazia`. Vermelho na pausa automática (3 falhas seguidas ou um 429), com o motivo, até o próximo pedido que o provedor responder; e `cota` quando a cota do dia acabou.
* `Uptime` conta desde que o processo do bot subiu: depois de uma queda, volta a zero mesmo que a sessão continue.
* Botões: **Enviar relatório** (a função depende do ambiente de produção, ver [TECH_STACK_BOT.md](TECH_STACK_BOT.md)) e **Encerrar bot**, que abre um **modal de confirmação** dizendo que o bot vai gravar tudo e fechar sem reiniciar.
* Abas: **Dashboard** e **Alertas (n)**, onde `n` é o número de itens pendentes. A aba Alertas é um link para a rota `/alerts`. Não há aba de Configurações no MVP. Quando ela vier, será a terceira aba: uma página única dividida em seções (decisão de 30/12/2026, detalhes no [ROADMAP_BOT.md](ROADMAP_BOT.md), "Configurações").
* **Seletor de sessão:** lista as sessões de `data/stats/` (um arquivo por execução do bot), com a atual marcada como "(Atual)". Os cartões de escopo "sessão" mostram a sessão escolhida. Na dashboard, o seletor troca a sessão dos cartões "SESSÃO" (os "HOJE" não mudam); no `/alerts` ele só mostra a atual. O botão "Enviar relatório" fica ativo quando o repositório de relatórios está configurado; sem ele, aparece desativado e o aviso ("repositório de relatórios não configurado") aparece ao passar o mouse.

### 3.2 Cartões
Cada cartão tem uma etiqueta de escopo: `SESSÃO` (sessão escolhida) ou `HOJE` (dia de cota do provedor).

| Cartão | Escopo | O que mostra | Fonte dos dados |
| :--- | :--- | :--- | :--- |
| **Pedidos** | Sessão | Total e quebra: OK, Cooldown, Negados, Mod/Cota | Eventos de estatística (`outcome`) |
| **Cota Gemini** | Hoje | Chamadas hoje / limite diário, com barra e %. Abaixo: chamadas, erros (429, timeout) e latência média **da sessão** | Contador diário (`data/usage.json`), limite (`limits.json`) e tentativas (`attempts`) do Gemini |
| **Orçamento Groq (fallback)** | Hoje | Uso hoje / limite diário **na unidade configurada** (hoje: pedidos, 100/dia; a imagem mostra tokens), com barra e %. Abaixo: fallbacks da sessão, erros (429 e timeout) e latência | Contador diário (`data/usage.json`), limite (`limits.json`) e tentativas (`attempts`) da Groq |
| **Consumo de tokens** | Sessão | Entrada e saída totais, e a entrada por provedor. "Sem texto salvo" | `tokensIn`, `tokensOut` e `provider` de cada tentativa (`attempts`) |
| **Linha do tempo** | Sessão | Barras a cada 15 min, empilhadas por provedor (Gemini e Groq) | `ts` e `provider` das tentativas |
| **Comandos respondidos** | Sessão | Rosca por ação, só respostas efetivamente enviadas | `action`, `outcome` |
| **Personas** | Sessão | Barras por persona, com a padrão marcada | `persona`, `outcome` |
| **Top 5: melhores amigos do Pixiu** | Sessão | Quem mais pediu ao bot, contagem de pedidos por usuário. Rodapé: nº de usuários em opt-out (fora do ranking) | `user`, `data/optout.json` |
| **Bloqueios, fila e cooldowns** | Sessão | Linhas da seção 3.3 | `outcome` |

Definições:
* **OK** = `ok` + `review_approved`.
* **Cooldown** = `cooldown_user` + `cooldown_action` + `cooldown_global`.
* **Negados** = `denied` + `idle` (chat parado).
* **Mod/Cota** = `blocked_input` + `blocked_output` + `review_rejected` + `review_expired` + `queue_full` + `quota_error`.
* **Pedidos** = OK + Cooldown + Negados + Mod/Cota.
* **Comandos respondidos** e **Personas** contam só as respostas enviadas (OK), com o total no título.
* Os valores dos limites (60s, 45s/20s, 5/min, 500 RPD do Gemini, 100 RPD da Groq), o nome do modelo e o rótulo dos cartões vêm da **configuração**, nunca fixos no front.

**Implementação** (marco 6, 29/12/2026):
* Os títulos dos cartões de cota saem do `/api/quota`: o principal vira "COTA GEMINI (FLASH-LITE)", a partir do nome do modelo; o fallback, "ORÇAMENTO GROQ (FALLBACK)".
* **Cores dos gráficos:** as da imagem, em tons quentes. Na rosca, os 5 tons vão do amarelo ao vermelho e alguns vizinhos ficam parecidos. Por isso, a legenda sempre mostra o nome e o número de cada fatia, e cada barra mostra o valor ao lado. Passando o mouse, aparecem os números de cada coluna e barra.
* **Rosca:** até 5 fatias; acima disso, as menores viram "Outros".
* **Largura da tela:** 4 colunas no PC, 2 em telas médias e 1 no celular.

### 3.3 Linhas do cartão de bloqueios
1. Cooldowns, com detalhe (usuário · ação · global).
2. Sem permissão (papel negado) e chat parado, com o detalhe.
3. Entrada barrada (nível 1).
4. Fila nível 2: rejeitadas, expiradas e recusadas por fila cheia, com aprovadas no detalhe.
5. Saída barrada (nível 1 e recusa da IA).
6. Cota esgotada ou falha dupla.

### 3.4 Atualização
Os cartões se atualizam sozinhos. Sugestão: consulta à API a cada 5 segundos (simples). Os alertas usam SSE ([MODERATION_BOT.md](MODERATION_BOT.md)).

### 3.4.1 Retorno do "Enviar relatório"
**Onde aparecem os avisos** (decisão do streamer, 29/12/2026): o resultado do envio não fica mais ao lado do botão, como na imagem, porque desalinhava o cabeçalho. Ele aparece na área de avisos da página, logo abaixo do cabeçalho, a mesma da faixa de conexão do `/alerts`. Sucesso: faixa verde "Relatório enviado às HH:MM.", que some em 8 s. Erro: faixa vermelha "Falha ao enviar o relatório: <motivo>. Veja o terminal do bot.", que fica até ser fechada no ×.

Imagem: [design/states.png](../design/states.png), linha de baixo.
* **Enviando:** botão desabilitado com o texto "Enviando..." e barrinha pixelada animada.
* **Sucesso:** botão volta ao normal e aparece a etiqueta verde "Relatório enviado às HH:MM".
* **Erro:** etiqueta vermelha "Falha ao enviar. Veja o terminal do bot." e, abaixo, uma caixa com o motivo curto (lista em [STATS_BOT.md](STATS_BOT.md), seção 3.1). O texto de exemplo da imagem ("git push recusado...") é só ilustração; as mensagens reais dependem das dependências do botão, definidas no ambiente de produção.

### 3.5 Modal "Encerrar bot"
Imagem: [design/states.png](../design/states.png), canto inferior esquerdo. Texto na imagem: "O bot vai gravar tudo e fechar. Ele NÃO reinicia sozinho. Para voltar, será preciso iniciá-lo no PC."
* Segue o estilo das janelas (moldura pixelada, barra de título com o botãozinho de fechar).
* Fundo da página desfocado e escurecido.
* Fecha (cancela) ao clicar fora, ao apertar **Esc** e ao clicar no botão de fechar da barra.
* Dois botões embaixo: **Cancelar** e **Encerrar bot** (o de encerrar em destaque de perigo).
* Texto: o bot vai gravar tudo e fechar, **sem reiniciar sozinho**.
* O foco começa em **Cancelar**, para um Enter acidental não encerrar o bot.

## 4. Alertas (rota `/alerts`)
Imagens: [desktop](../design/alerts-desktop.png) e [celular](../design/alerts-mobile.png).

**Desktop:** mesmo cabeçalho da dashboard e duas colunas. **Faixa de conexão só quando há problema** (decisão do streamer, 29/12/2026): conectado, não há faixa, e uma bolinha verde no título da fila indica que a página está ao vivo; sem conexão, a faixa vermelha aparece; ao reconectar, "Reconectado" aparece por 3 segundos e some. À esquerda, a **Fila de aprovação** (pendentes e máximo vêm da configuração): cada cartão mostra `@usuário · ação · persona`, contador regressivo com barra (vermelho quando falta pouco), a resposta que o bot gerou com a palavra ofensiva destacada, e os botões **Aprovar**, **Rejeitar** e **Marcar usuário**. Itens com `direction: input` (pedido com ofensa, segurado antes da IA) não têm resposta: o cartão mostra o **pedido** com o termo destacado e uma etiqueta "PEDIDO" (a imagem não tem esse caso; seguir o mesmo estilo do cartão). À direita, **Bloqueios (recentes)** (horário, usuário, tipo, etiqueta e o texto completo que causou o bloqueio; os 50 mais recentes da sessão). Etiquetas: ENTRADA e SAÍDA (nível 1), IA (recusa do provedor) e, desde 29/12/2026 (decisão do streamer), os itens da fila que não foram enviados: REJEITADO, EXPIROU e FILA CHEIA. Só o nível 1 toca som; os demais entram em silêncio (o aviso da fila já tocou na entrada) e **Xingamentos na entrada (nível 2)**, só aviso. Rodapé: "Registro guardado só neste PC por 30 dias".

**Celular:** cabeçalho compacto com sino e contador, faixa de status, abas **Fila**, **Bloqueios** e **Entrada**, cartões em largura total e botões grandes (mínimo 48 px de altura). O botão de menu leva à dashboard. Sem conexão com o bot: a faixa fica vermelha ("Sem conexão com o bot. Tentando reconectar...") e as abas ficam apagadas.

Nesta página o seletor de sessão do cabeçalho não afeta nada: alertas são sempre os do momento.

Conteúdo definido em [MODERATION_BOT.md](MODERATION_BOT.md), seção 4: fila de aprovação com **Aprovar**, **Rejeitar** e **Marcar usuário**, bloqueios do nível 1, xingamentos comuns na entrada e ocorrências recentes; aviso sonoro e vibração (onde houver) para itens novos; faixa clara quando perder conexão ou sessão. A mesma página precisa funcionar bem **no celular**, como uma página comum: sem Wake Lock nem exigência de tela ligada. Ao abrir, um botão **"Ativar som"** libera o áudio (regra de autoplay dos navegadores); até ser tocado, aparece a faixa "som desativado". Sem notificações do navegador e sem HTTPS na primeira versão.

**Histórico do usuário:** clicar no nome de um usuário em qualquer cartão abre um painel (no estilo das janelas e dos cartões existentes; não há imagem de referência) com as ocorrências dele nos últimos 30 dias: data, tipo, categoria, texto e observação, do mais recente para o mais antigo. Dados de `GET /api/moderation/user/:nome`. Fecha como os modais (clique fora, Esc ou botão de fechar).

## 5. O que ainda precisa ser desenhado
Só o **painel de histórico do usuário** (página `/alerts`) não tem imagem: segue o estilo das janelas e cartões existentes. As demais telas e estados têm imagem. Se surgirem funções novas (por exemplo, edição de permissões), elas precisam de desenho próprio.

Dashboard no celular: a imagem mostra só a parte de cima. Regra para o resto: cartões empilhados na mesma ordem do desktop, chips com rolagem lateral, botões em largura total.

## 6. Divergências entre a imagem e os MDs, a corrigir ao implementar
* O cartão "Pedidos na live" deve se chamar **"Pedidos na sessão"**: o bot não sabe se a live está no ar, só mede a sessão.
* "HOJE" significa o **dia de cota de cada provedor**. O horário em que cada um zera será definido ao estudar os provedores.
* O ranking é **só de quem mais fala com o bot**. Ranking de quem mais fala no chat não faz parte do projeto (outros bots, como StreamElements e Streamlabs, já fazem).
* A aba "Alertas" abre a rota `/alerts` (página própria).
* Os chips de status e os botões das janelas são decorativos.
* O texto do login pode permanecer sempre visível; o link "Redefinir senha" não faz ação por si.

## 7. Ajustes visuais do marco 6 (resolvidos em 29/12/2026)
Observações do streamer em 29/12/2026, comparando a página no ar com as imagens de `design/`:
* **Janela do cabeçalho sem borda embaixo:** a separação é só a linha da página, no fim do fade.
* **Aba não selecionada:** a linha do cabeçalho passa **por cima** da parte de baixo da aba; só a aba selecionada "abre" a linha.
* **Chips do cabeçalho** (`Canal`, `Twitch`, `Gemini`, `Groq`, `Uptime`, endereço): o fundo é bem mais claro que o atual, num marrom acinzentado, e quase sem borda.
* **Fonte das abas:** um pouco mais grossa (mais negrito) na referência.
* **Etiquetas `SESSÃO` e `HOJE`:** fundo da janela, borda e texto âmbar (estavam todas laranja, ilegíveis).
* **Um fundo só** para a página, as janelas, os cartões e as abas; aba não selecionada sem borda; linha da página com um brilho leve para cima.

## 8. Configurações (rota `/settings`, marco 8, implementado em 30/12/2026)
Decisão de 30/12/2026. Escopo e regras no [ROADMAP_BOT.md](ROADMAP_BOT.md), "Configurações"; rotas no [API_BOT.md](API_BOT.md), seção 6.1.
* **Sem imagem de referência:** a página segue o estilo das outras telas (seção 1 e seção 7): mesmo cabeçalho, mesmo fundo, caixas com a moldura em degraus, botões cheios e chips. Os ajustes visuais vêm depois, com a tela pronta.
* **Layout:** uma página só, com as seções empilhadas (Ações e permissões, Personas, Comandos de texto, Comandos com IA, Frases, Limites, Alertas, Opt-out), cada uma numa caixa com título e o botão **Salvar** no cabeçalho dela. No celular, as caixas ocupam a largura toda.
* **Aba:** terceira aba do cabeçalho, **Configurações**, depois de Dashboard e Alertas.
* **Avisos:** sucesso e erro de cada Salvar aparecem em `#notices`, como no "Enviar relatório" (seção 3.4.1). O erro de validação lista os campos recusados.
* **Componentes novos**, todos no estilo pixel art atual:
  * **Checkbox** e **interruptor liga/desliga** com a moldura em degraus.
  * **Campo de texto** como o do login (`.field`) e **caixa de texto grande** para o system prompt, com rolagem no tema.
  * **Listas editáveis** (personas, as duas listas de comandos, opt-out) com botões de adicionar e remover; remover pede confirmação.
  * **Teto ao lado** de cada campo de limite, em texto secundário.
* **Seção Alertas** (etapa 6): o interruptor do som fica guardado no próprio navegador (`localStorage`, chave `pixiu.sound`). Com o som desligado, a página de alertas não toca nem mostra a faixa "Ativar som"; a vibração continua. O Salvar dessa seção não chama a API.
* **Seção Opt-out** (etapa 6): lista com um botão Remover por pessoa, que pede confirmação e já remove (a seção não tem Salvar).
