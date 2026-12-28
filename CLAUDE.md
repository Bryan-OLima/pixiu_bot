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

Revisão do planejamento (REVISAO_PLANEJAMENTO.md, na raiz):
- Nenhum código até todos os itens da revisão estarem resolvidos.
- Resolver um item por vez, na ordem do arquivo, só com aprovação do streamer para cada mudança.
- A decisão vai para o .md permanente em docs/ (ou para config/). Na revisão, só marcar `[x]` e uma linha "Decisão: resolvido em DATA. Ver <arquivo>, seção N."
- Um commit por item concluído.
