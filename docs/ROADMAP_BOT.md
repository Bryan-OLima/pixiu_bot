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

## Personas
* Lista de personas selecionáveis em [PERSONAS_BOT.md](PERSONAS_BOT.md), com troca da persona padrão pelo painel.
