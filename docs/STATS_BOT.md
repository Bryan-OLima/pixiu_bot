# Estatísticas do Bot

Coleta de dados de uso durante a live, para otimizar cooldowns, limites e personas. A coleta entra no MVP. A dashboard que lê esses dados também faz parte do MVP ([SPECS_BOT.md](SPECS_BOT.md), "MVP e marcos de implementação").

---

## 1. O que é coletado
Um **evento por interação com o bot**, sem nenhum texto de mensagem.

| Campo | Exemplo | Para quê |
| :--- | :--- | :--- |
| `ts` | `2026-12-23T21:04:12Z` | Linha do tempo da live |
| `action` | `resumo`, `vibe`, `explica`, `pergunta`, `enquete` | Comandos mais usados |
| `persona` | `narrador`, `rabugento` | Personas mais pedidas |
| `outcome` | `ok`, `cooldown_user`, `cooldown_action`, `cooldown_global`, `denied`, `idle`, `blocked_input`, `blocked_output`, `review_approved`, `review_rejected`, `review_expired`, `queue_full`, `quota_error` | Onde o bot está barrando |
| `provider` | `gemini`, `groq`, `null` | Quem **respondeu** de fato (`null` se ninguém respondeu) |
| `attempts` | lista, ver abaixo | Cada chamada feita à IA, em ordem. Vazia quando o pedido não chamou a IA (cooldown, nível 1, chat parado...) |
| `skipped` | `["gemini"]` | Provedores pulados por estarem em pausa automática ([ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md), seção 3) |
| `user` | `fulano` | **Só para o ranking de quem mais fala com o bot** |

**Cada item de `attempts`** (decisão do streamer, 28/12/2026; antes o evento tinha um só `error` e perdia a falha do primeiro provedor num fallback):
| Campo | Exemplo | Observação |
| :--- | :--- | :--- |
| `provider` | `gemini` | |
| `error` | `429`, `timeout`, `erro`, `vazia`, `recusa`, `null` | `null` = sucesso; `recusa` = o provedor recusou por segurança |
| `latencyMs` | `820` | |
| `tokensIn` / `tokensOut` | `1480` / `92` | `null` quando o provedor não informou (ex.: timeout) |

Exemplo de fallback:
```json
{ "ts": "2026-12-28T21:04:12Z", "action": "resumo", "persona": "narrador", "user": "fulano",
  "outcome": "ok", "provider": "groq",
  "attempts": [
    { "provider": "gemini", "error": "timeout", "latencyMs": 4000, "tokensIn": null, "tokensOut": null },
    { "provider": "groq",   "error": null,      "latencyMs": 410,  "tokensIn": 1450, "tokensOut": 88 }
  ],
  "skipped": [] }
```

**Como cada pedido vira `outcome`** (marco 6, 29/12/2026):
* Não geram evento: `!ignorar`/`!voltar`, quem está em opt-out, mensagem sem marcação e marcação sem ação reconhecida (não são pedidos).
* `idle`: "chat parado" (resumo sem mensagens suficientes no buffer). Conta em **Negados** na dashboard.
* Cooldown com mais de uma camada ao mesmo tempo: vale a primeira (usuário, depois ação, depois global).
* Recusa de segurança do provedor: `blocked_output` (nada foi enviado), com `provider: null`.
* Falha dos dois provedores e cota esgotada: `quota_error`.
* Pedido segurado na fila (`ofensas`): rejeitado, expirado ou bot encerrado geram o evento na decisão; aprovado segue para a IA e o evento sai no resultado, como `review_approved`.

O ranking é só de quem mais fala **com o bot**. Ranking de quem mais fala no chat não faz parte do projeto: o StreamElements e o Streamlabs já fazem. Nada de texto de mensagem nos eventos. Ocorrências de moderação (com usuário e texto) ficam em arquivo separado: [MODERATION_BOT.md](MODERATION_BOT.md).

## 2. Gravação em tempo real
* **Eventos:** cada evento é anexado como uma linha (JSONL) em `data/stats/AAAA-MM-DD_HHMMSS.jsonl` (com segundos, para dois arquivos nunca terem o mesmo nome). Se a energia cair, só se perde o evento que estava sendo escrito.
* **Sessão e quedas** (decisão do streamer, 28/12/2026):
  * Uma sessão nova a cada início do bot, **exceto depois de uma queda**: se o bot reiniciar até **10 minutos** (configurável no `settings.json`) depois da última atividade e a sessão anterior **não foi encerrada** pelo botão "Encerrar bot", ele **continua a mesma sessão**, acrescentando linhas aos mesmos arquivos de estatísticas e de moderação.
  * `data/session.json` guarda o id da sessão, a última atividade (atualizada a cada minuto) e se ela foi encerrada.
  * "Encerrar bot" e o `Ctrl+C` no terminal sempre fecham a sessão; o próximo início abre outra. Só uma queda (o supervisor reiniciando o bot) continua a sessão (marco 4, 29/12/2026).
  * A continuação grava um evento `{ "ts": "...", "type": "restart" }` (sem texto), para a dashboard poder contar as quedas.
  * Na queda, a fila de aprovação expira em silêncio e os cooldowns zeram (ficam em memória); o orçamento diário não zera (`data/usage.json`).
* **Sem banco de dados.** Arquivos simples bastam. O resumo da live é calculado a partir dos eventos, na hora de exibir.
* **Sem apagamento automático.** As estatísticas são o histórico de uso e ficam guardadas.

## 3. API local e dashboard
Tudo roda localmente, em um único processo (o bot), sem nuvem e sem Netlify.

* **API:** o bot expõe uma API HTTP na rede local, escutando em `0.0.0.0:PORTA` para que outros aparelhos da casa possam consumi-la. Endpoints de leitura das estatísticas e o de envio do relatório.
* **Front-end:** HTML, CSS e JavaScript simples, que apenas consome a API, sem framework (Angular só se um dia for preciso desacoplar o front). O mesmo front pode ser aberto em qualquer aparelho da rede.
* **Servir o front pelo próprio bot (recomendado):** o bot também serve os arquivos estáticos do front em `http://IP-DO-PC:PORTA`. Abrir o HTML direto do disco (`file://`) não é confiável (o navegador bloqueia módulos e chamadas à API nesse modo). Pelo servidor, não há esse problema nem CORS.
* **Clientes:** por enquanto, só o navegador (PC e notebook de stream). Mais tarde, um APK Android consumindo a mesma API (o Android bloqueia HTTP sem criptografia por padrão, então o app precisará de uma permissão explícita para a rede local).
* **Segurança:** senha ou token em todos os endpoints. A API nunca devolve chaves, tokens da Twitch nem configuração sensível. Porta liberada no firewall do Windows apenas para a rede privada. Erros da API não podem derrubar o bot (tratados à parte).
* **Endereço:** `0.0.0.0` é onde o bot escuta; quem acessa usa o IP real do PC, que pode mudar. Sem acesso ao roteador: o bot mostra o endereço atual ao iniciar (console e dashboard) e, se necessário, fixa-se o IP manualmente nas propriedades do adaptador de rede do Windows, com um número alto e incomum da faixa. O nome do computador funciona no Windows, mas geralmente não no Android.
* **Notebook de stream:** só abrir a dashboard fora da live, para não pesar o OBS.
* **Botão "Encerrar bot":** grava tudo o que estiver pendente e fecha o bot. Chama um endpoint protegido pela senha e é mais seguro do que `Ctrl+C`. Detalhes em [TECH_STACK_BOT.md](TECH_STACK_BOT.md).

## 3.1 Envio do relatório
* A dashboard tem um botão **"Enviar relatório"**.
* O botão faz commit e push da pasta `data/stats/` para um repositório do GitHub, usando o git já configurado na máquina. Não usa API nova nem autorização extra.
* **O repositório deve ser privado**, porque os arquivos têm nomes de usuários (para o ranking). Em repositório público, esses nomes ficariam expostos.
* Se o envio falhar, os arquivos continuam locais e nada se perde.
* **Só `data/stats/` é enviada.** O registro de moderação ([MODERATION_BOT.md](MODERATION_BOT.md)) nunca entra no envio.
* **Onde fica o repositório** (decisão do streamer, 28/12/2026): um **clone separado, fora da pasta do código**, de um repositório **privado** no GitHub: `github.com/Bryan-OLima/pixiu_reports` (criado em 28/12/2026). O caminho vem da variável `REPORTS_REPO_PATH` do `.env`. Aceita caminho absoluto ou **relativo**; o relativo é resolvido **a partir da raiz do projeto** (a pasta `Bot/`), nunca da pasta de onde o terminal foi aberto. Valor usado pelo streamer: `../pixiu_reports` (clone ao lado de `Bot/`).
* **Como envia:** copia os arquivos de sessão de `data/stats/` (só os `AAAA-MM-DD_HHMMSS.jsonl`) para a pasta **`stats/` do clone** (decisão do streamer, 29/12/2026: a raiz fica livre para um README), faz commit e push. Nunca copia `data/moderation/`, `data/optout.json` nem outro arquivo.
* **Detalhes do envio** (marco 7, 29/12/2026):
  * Mensagem do commit: `relatório: DD/MM/AAAA HH:MM (N sessões)`. Sem mudança desde o último envio, não há commit novo; o push roda mesmo assim.
  * O git roda sem terminal (se pedir senha, falha em vez de travar o bot), com limite de 60 s.
  * Recusa o caminho se ele ficar dentro da pasta do bot.
  * O erro mostrado na página é um motivo curto ("git push recusado (sem acesso ao repositório)", "sem internet ou GitHub fora do ar", "o repositório remoto tem mudanças novas", "git sem nome/e-mail configurado"...), nunca o caminho, a URL nem a saída crua do git. O terminal mostra a primeira linha do erro, sem URLs.
  * Linhas quebradas (de uma queda no meio da escrita) não são enviadas.
* **Credenciais:** as do git já configurado no PC. **Nenhum token no `.env`** nem no bot.
* **Opt-out:** a cada envio, antes do commit, o nome de quem deu opt-out vira `null` em todos os arquivos copiados. O histórico do git não é reescrito (commits antigos podem conter o nome); aceitável porque o repositório é privado.
* **Envio síncrono:** a chamada espera o fim (contrato em [API_BOT.md](API_BOT.md)), com `409` se já houver envio em andamento.
* **Sem configuração:** se `REPORTS_REPO_PATH` não existir ou não for um repositório git, o botão aparece desabilitado com o aviso "repositório de relatórios não configurado". O bot funciona normalmente.

## 4. SQLite
Não é necessário agora. Um arquivo SQLite é um binário: no git ele gera conflitos e não mostra diferenças, o que complica o envio pelo botão. Se os JSONL ficarem pesados, a dashboard pode importá-los para SQLite localmente, sem mexer no formato da coleta.

## 5. Decisões fechadas
* **Front servido pelo bot:** o bot entrega os arquivos estáticos do front. O custo é desprezível: só trabalha quando alguém abre a página.
* **Porta:** `3737` (configurável por `PORT` no `.env`).
* **Senha:** hash no `.env`, conforme [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md), seções 11 e 13.
* **Endereço:** o bot imprime o IP atual ao iniciar; o acesso nos outros aparelhos é por esse endereço.
