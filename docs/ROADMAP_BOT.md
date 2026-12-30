# Roadmap: Bot de Chat com IA

Implementações futuras, fora do escopo da primeira versão. Quando uma entrar em desenvolvimento, ela passa para [SPECS_BOT.md](SPECS_BOT.md) ou [ARCHITECTURE_BOT.md](ARCHITECTURE_BOT.md).

---

## Hospedagem
* **Rodar o bot no moto g8 (Termux).** Desenvolvimento e testes acontecem no PC gamer; depois o mesmo código Node.js é levado para o celular.
  * Pontos de atenção: wakelock, desativar a otimização de bateria para o Termux, proteger a tela (as chaves de API ficam no aparelho).

## Plataformas
* **Suporte à Kick.** API e autenticação diferentes das da Twitch, e as regras de bot da plataforma ainda precisam ser verificadas.

## Controle de acesso
* **Painel simples em HTML/CSS** para gerir as permissões por ação, com checkboxes (`[x] todos`, `[ ] inscritos`, `[ ] vips`, `[ ] mods`; o broadcaster é sempre liberado). Ele edita o `config/permissions.json`, que já existe desde a primeira versão.
  * **Onde fica** (decisão de 30/12/2026): terceira aba do cabeçalho, **Permissões** (pode virar **Config** se entrarem outros ajustes, como cooldowns e personas), atrás do mesmo login e usável no celular. Não fica na dashboard, para não misturar estatística com configuração.
  * **Tela:** um quadro no estilo das caixas atuais, com uma linha por ação (resumo, vibe, explica, pergunta, enquete) e as colunas todos, inscritos, vips e mods. O broadcaster não aparece, porque é sempre liberado.
  * **Salvar:** botão cheio no cabeçalho do quadro. Grava o `permissions.json` e recarrega sem reiniciar o bot. Sucesso e erro aparecem em `#notices`, como no "Enviar relatório".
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
* **`!ideia` / `!desafio`**: depende do nome do jogo atual, que vem do HUD. Exige integração entre os dois projetos.
* **Ação `conversa`** (decisão do streamer, 29/12/2026; para depois do marco 7): responder a frases que marcam o bot sem ação reconhecida, como "@pixiu_bot bardin me dê um feliz natal". Hoje elas são ignoradas, porque não têm palavra-chave nas 5 primeiras palavras nem terminam em `?`.
  * Entra só quando nenhuma outra ação foi reconhecida e segue o mesmo fluxo das outras: permissão, filtros de entrada e saída, cooldowns, cota e persona (o nome da persona no texto continua escolhendo quem responde).
  * **Cooldown próprio de 1 minuto**, além dos cooldowns por usuário e global.
  * **Ignora marcações curtas:** menos de 3 palavras depois do nome do bot (ex.: "@pixiu_bot oi", "@pixiu_bot kkkk").
  * **Desligável** pelo `actions.json` e pela permissão, como as outras ações.
  * Ao implementar, a regra de interpretação muda em [SPECS_BOT.md](SPECS_BOT.md).

## Personas
* Lista de personas selecionáveis em [PERSONAS_BOT.md](PERSONAS_BOT.md), com troca da persona padrão pelo painel.
