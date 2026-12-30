# Roadmap: Bot de Chat com IA

Implementações futuras, fora do escopo da primeira versão. Quando uma entrar em desenvolvimento, ela passa para [SPECS_BOT.md](SPECS_BOT.md) ou [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md).

---

## Hospedagem
* **Rodar o bot no moto g8 (Termux).** Desenvolvimento e testes acontecem no PC gamer; depois o mesmo código Node.js é levado para o celular.
  * Pontos de atenção: wakelock, desativar a otimização de bateria para o Termux, proteger a tela (as chaves de API ficam no aparelho).

## Plataformas
* **Suporte à Kick.** API e autenticação diferentes das da Twitch, e as regras de bot da plataforma ainda precisam ser verificadas.

## Configurações (página única)
> **Implementado no marco 8** (30/12/2026, branch `feat/marco-8-configuracoes`). A especificação vigente está em [SPECS_BOT.md](SPECS_BOT.md), [API_BOT.md](API_BOT.md) (seção 6.1) e [FRONTEND_BOT.md](FRONTEND_BOT.md) (seção 8); esta seção fica como registro.

Decisão de 30/12/2026. Terceira aba do cabeçalho, **Configurações**: uma página só, dividida em **seções** (não em páginas ou subabas), atrás do mesmo login e usável no celular. Não fica na dashboard, para não misturar estatística com configuração.

**Regras de todas as seções**
* **Salvar:** cada seção tem um botão cheio no cabeçalho. Ao salvar, o arquivo correspondente em `config/` é validado e recarregado sem reiniciar o bot. Se a validação falhar, nada é gravado, e o erro aparece em `#notices` (assim como o sucesso), como no "Enviar relatório".
* **Gravação segura:** grava num arquivo temporário e renomeia por cima (o arquivo nunca fica pela metade). Antes, guarda a versão anterior como `<arquivo>.bak` em `config/`, para desfazer à mão.
* **Recarga:** a carga já existe desde o marco 1 (`src/config/store.ts` observa `config/` e, se o arquivo novo for inválido, mantém o anterior). A página valida **antes** de gravar, com as mesmas regras do `validate.ts`, para o erro voltar na hora em vez de só no terminal. Cooldowns em andamento e itens na fila não são zerados quando uma regra muda: a regra nova vale a partir do pedido seguinte.
* **Acesso:** qualquer aparelho logado na rede local pode editar tudo, inclusive system prompts e opt-out (decisão do streamer, 30/12/2026: tudo fica na rede local).
* **Fora da página:** a lista de bloqueio (`config/blocklist.json` tem termos ofensivos reais; a edição continua direto no arquivo), a regra base dos prompts (no `settings.json`) e qualquer chave ou valor do `.env`.

**Seções**
* **Ações e permissões:** um quadro com uma linha por ação (resumo, vibe, explica, pergunta, enquete e, quando existir, `conversa`). Cada linha tem um interruptor liga/desliga (`actions.json`), o cooldown da ação e as colunas todos, inscritos, vips e mods (`permissions.json`). O broadcaster não aparece, porque é sempre liberado. Os cooldowns por usuário e global também ficam aqui.
* **Personas** (`personas.json`): troca da persona padrão; criação e edição de personas (nome, emoji, palavras que a chamam e system prompt).
  * O system prompt de cada persona pode ser editado e detalhado à vontade. As **regras base** (segurança, regras da Twitch, formato da resposta) são montadas à parte e **não aparecem nem são editáveis** nesta tela.
  * Ao salvar, recusa palavras de chamada repetidas entre personas ou iguais às palavras-chave das ações.
* **Comandos de texto** (ver "Comandos com `!`" em "Comandos"): adicionar, editar e remover comandos que respondem um texto fixo. `!ignorar` e `!voltar` aparecem como fixos e não podem ser removidos.
* **Comandos com IA:** seção separada da anterior, para adicionar, editar e remover comandos que disparam uma ação de IA. Cada um escolhe a ação (e, se quiser, a persona).
* **Frases** (`messages.json`): as frases do bot (cooldown, cota esgotada, resposta barrada, recusa por persona, opt-out, pedido em análise).
* **Limites** (`limits.json`): o orçamento diário de cada provedor e a porcentagem em que o bot para, dentro do teto do plano (`daily.providerMax`, que aparece ao lado e recusa valores acima; implementado na etapa 5, 30/12/2026). Não há cota por usuário: o uso por pessoa é controlado pelos cooldowns; o tempo até um pedido em análise expirar e o tamanho máximo da fila.
* **Alertas:** liga/desliga do som dos alertas, guardado no próprio aparelho (`localStorage`), sem arquivo em `config/`.
* **Opt-out:** ver e remover quem está em `data/optout.json`. Só pela rede local: o arquivo nunca sai do PC.

## Controle de acesso
* **Shared Chat:** incluir no buffer as mensagens dos outros canais em lives em colaboração (hoje são ignoradas por completo), se fizer falta no resumo e na vibe.
* **Abrir o bot para todo o chat**, quando o projeto estiver estável e as cotas permitirem.

## Personas
* **Explicação das personas para o chat:** um comando (ex.: `!personas`) ou texto no painel da Twitch dizendo o que cada emoji significa (🎙️ narrador, 🍺 taverneiro, 👴 velho rabugento) e como pedir cada uma. No MVP, as mensagens levam só o emoji, sem o nome (decisão do streamer, 28/12/2026).

## Moderação
* **Emotes de terceiros (7TV, BTTV, FFZ):** baixar as listas dessas plataformas para tratá-los como emotes no buffer, se na prática eles poluírem o contexto.
* **Ver o chat ao vivo** na página de alertas, para marcar manualmente qualquer mensagem, não só as sinalizadas.
* **Timeout automático** depois de N ocorrências do mesmo usuário (hoje o bot só registra e avisa).
* **Alerta com a tela apagada**, via app Android nativo (APK).

## Clientes
* **App Android (APK)** consumindo a mesma API. O login devolve um token `Bearer` (ver [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md), seção 13) e o app precisa de permissão explícita para HTTP na rede local. Permitirá também o alerta com a tela apagada.

## Comandos
* **Comandos com `!`** (decisão de 30/12/2026): comandos que o bot lê sem ser marcado, gerenciados na seção Comandos da página Configurações. A [SPECS_BOT.md](SPECS_BOT.md) já prevê esses comandos; no MVP só existem `!ignorar` e `!voltar`.
  * **Primeira versão: texto fixo.** Cada comando responde um texto definido pelo streamer (ex.: `!personas`). Vale só como primeira palavra, sem diferenciar maiúsculas, com cooldown próprio e com a permissão da tabela. A resposta passa pelo filtro de saída, como qualquer mensagem do bot.
  * **Arquivo:** `config/commands.json`, uma entrada por comando com nome, tipo (`texto` ou `acao`), texto (ou ação), cooldown e permissão. Nomes não podem repetir nem colidir com `!ignorar` e `!voltar`.
  * **Comandos com IA** (etapa 8 do marco 8): o tipo `acao` dispara uma ação de IA existente (ex.: `!resumo`), passando pelo mesmo fluxo de uma marcação: permissão, filtros, cooldowns, cota e persona. Os dois tipos ficam no mesmo arquivo, mas em seções separadas na página.
* **`!ideia` / `!desafio`**: depende do nome do jogo atual, que vem do HUD. Exige integração entre os dois projetos.
* **Ação `conversa`** (decisão do streamer, 29/12/2026; para depois do marco 7): responder a frases que marcam o bot sem ação reconhecida, como "@pixiu_bot bardin me dê um feliz natal". Hoje elas são ignoradas, porque não têm palavra-chave nas 5 primeiras palavras nem terminam em `?`.
  * Entra só quando nenhuma outra ação foi reconhecida e segue o mesmo fluxo das outras: permissão, filtros de entrada e saída, cooldowns, cota e persona (o nome da persona no texto continua escolhendo quem responde).
  * **Cooldown próprio de 1 minuto**, além dos cooldowns por usuário e global.
  * **Ignora marcações curtas:** menos de 3 palavras depois do nome do bot (ex.: "@pixiu_bot oi", "@pixiu_bot kkkk").
  * **Desligável** pelo `actions.json` e pela permissão, como as outras ações.
  * Ao implementar, a regra de interpretação muda em [SPECS_BOT.md](SPECS_BOT.md).

## Personas
* Lista de personas selecionáveis em [PERSONAS_BOT.md](PERSONAS_BOT.md), com troca da persona padrão pelo painel.
