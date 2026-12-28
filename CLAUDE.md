# Pixiu_bot

Bot de chat da Twitch com IA. Antes de qualquer mudança, leia docs/SPECS_BOT.md, docs/ARCHITECTURE_BOT.md e docs/TECH_STACK_BOT.md.

Regras:
- TypeScript sobre Node.js, Twurple, Express, SSE. Sem banco de dados: arquivos JSON/JSONL.
- Segredos só no .env (nunca versionado). Nunca imprimir chaves ou tokens em logs.
- data/ nunca vai para o git. data/moderation/ e data/optout.json nunca saem do PC.
- Logs e estatísticas não guardam texto de mensagens do chat. Só o registro de moderação guarda texto.
- config/blocklist.json contém termos ofensivos reais usados só para filtragem. Não alterar sem pedido explícito. Nunca escrever termos de ódio na lista: preencher o nível 1 é tarefa do streamer.
- Quando uma decisão mudar, atualize o .md correspondente em docs/ no mesmo trabalho.
- TODO_USUARIO_BOT.md (na raiz) é a lista de tarefas do streamer: nunca execute essas tarefas. Só escreva nesse arquivo quando o streamer pedir, e só marque algo como concluído se ele disser que concluiu.

Commits:
- Nunca assinar commits: sem `Co-Authored-By` e sem qualquer menção à IA. O autor é o streamer.
- Mensagem no padrão `tipo: descrição`, em português, minúsculas (ex.: `docs: alinha blocklist e docs de filtro (item 1 da revisão)`).
- Só commitar ou dar push quando o streamer pedir ou aprovar.
- Antes de cada commit, conferir o diff (`git diff --staged`) contra as regras: nenhum segredo ou token, nada de `.env` nem de `data/`, nenhum texto de mensagem do chat em log ou estatística, nenhum termo de ódio escrito no blocklist. Se algo violar, parar e avisar o streamer.

Revisão do planejamento (REVISAO_PLANEJAMENTO.md, na raiz):
- Concluída em 28/12/2026: os 31 itens estão resolvidos e as decisões estão nos .md de docs/. O arquivo fica como registro histórico; não reabrir itens. Decisão nova vai direto para o .md permanente em docs/.

Implementação por marcos (docs/SPECS_BOT.md, "MVP e marcos de implementação"):
- Seguir os marcos na ordem (1 a 7). Só começar um marco quando o streamer pedir.
- Dentro do marco, trabalhar em etapas pequenas, mostrando o plano antes e pedindo aprovação.
- Um commit por etapa concluída, no padrão `tipo: descrição` (ex.: `feat: carga e validação da configuração (marco 1)`).
- Código e docs andam juntos: se a implementação mudar uma decisão, atualizar o .md no mesmo commit.
- Testes com Vitest para a lógica pura, sem rede (Twitch e provedores simulados).
- Nunca editar o .env (ele tem as chaves do streamer); pedir ao streamer para ajustar.
