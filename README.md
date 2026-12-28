# Pixiu_bot

Bot de chat da Twitch com IA para o canal **siujoga**. Quando é marcado (`@Pixiu_bot`), resume o chat, mede a vibe da live, explica termos, responde perguntas e sugere enquetes, cada resposta no tom de uma persona.

**Stack:** TypeScript sobre Node.js, Twurple (Twitch), Express e SSE, com Gemini Flash-Lite e fallback para a Groq. Sem banco de dados: arquivos JSON/JSONL.

**Estado:** em planejamento. Toda a especificação está em [`docs/`](docs/), começando por [`docs/SPECS_BOT.md`](docs/SPECS_BOT.md). A revisão em andamento está em [`REVISAO_PLANEJAMENTO.md`](REVISAO_PLANEJAMENTO.md).

> `config/blocklist.json` contém termos ofensivos reais, usados só para filtragem.
