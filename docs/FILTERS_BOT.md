# Filtros do Bot

Três momentos de filtragem: **entrada** (o que o usuário escreve e o que entra no buffer), **saída** (o que a IA gerou) e **revisão** (o streamer decide). Revisão, alertas e registro estão em [MODERATION_BOT.md](MODERATION_BOT.md). Os valores ficam em arquivos de configuração, não no código.

---

## 1. Níveis

| Nível | Conteúdo | Na entrada (mensagem do usuário) | Na saída (resposta da IA) |
| :--- | :--- | :--- | :--- |
| **1. Tolerância zero** | Discriminação (racismo, homofobia, transfobia, xenofobia, capacitismo), ameaças, incentivo a automutilação/suicídio, conteúdo sexual explícito, dados pessoais, golpes e divulgação | O bot **não chama a API**. A mensagem não entra no buffer. Gera registro de moderação e alerta. | Barrada automaticamente. Envia uma frase da coleção 3 de [MESSAGES_BOT.md](MESSAGES_BOT.md). Gera registro e alerta. |
| **2. Xingamento comum** | Palavrões e xingamentos não discriminatórios (leves e pesados) | Passa normalmente. Aparece como alerta na página de alertas, sem segurar nada. | A resposta **fica em fila de aprovação**; o streamer aprova ou rejeita. |
| **Livre** | Todo o resto | Passa. | Passa. |

Um palavrão pesado que não seja ódio entra no nível 2 por padrão. O streamer pode promover termos específicos ao nível 1 na lista.

## 2. Filtro de entrada
**Buffer do chat.** Uma mensagem **não entra** no buffer se:
* contiver link (`http`, `www`, domínios comuns);
* for repetição exata de uma mensagem recente do mesmo usuário;
* for spam curto (`kkk`, `F`, `+1`, emotes isolados);
* vier de um bot ou do próprio bot;
* for vazia ou só com emotes;
* contiver termo do **nível 1** (assim o resumo nunca cita esse conteúdo).

Mensagens de acionamento do bot (marcações) também não entram no buffer.

**Pedido ao bot.** O texto depois da marcação passa pela lista antes de qualquer chamada de API. Termo do nível 1 → o bot não chama a IA, grava o registro e alerta. Termo do nível 2 → segue normalmente e aparece como alerta.

## 3. Filtro de saída
Antes de enviar ao chat, a resposta da IA passa por:
1. **Normalização:** minúsculas, sem acentos, e troca de substituições comuns (`0`→`o`, `1`→`i`, `3`→`e`, `@`→`a`, `$`→`s`). Evita burlar a lista com "leetspeak".
2. **Busca na lista** (palavra inteira ou trecho, conforme a categoria).
3. **Truncamento** em 500 caracteres (limite da Twitch).
4. **Resultado:** nível 1 → barrada (coleção 3); nível 2 → fila de aprovação; nenhum → enviada.

## 4. Lista de bloqueio
A lista fica em `config/blocklist.json`. Os termos exatos **não estão neste documento**.

**Origem:** uma ou duas listas públicas de PT-BR servem de base. Só entra o que se encaixa nas categorias abaixo. O streamer revisa tudo, porque conhece o chat e as gírias, e a lista cresce com o uso. As listas públicas serão avaliadas antes de uso, por qualidade e falsos positivos.

| Categoria | Nível | Tipo de busca |
| :--- | :--- | :--- |
| Ofensas discriminatórias (racismo, sexismo, gordofobia, homofobia, intolerância religiosa) | 1 | palavra inteira |
| Ameaças e violência real | 1 | trecho |
| Automutilação e suicídio | 1 | trecho |
| Conteúdo sexual explícito | 1 | trecho |
| Dados pessoais (telefone, CPF, endereço, e-mail) | 1 | padrão (regex) |
| Golpes e divulgação (links, "me segue", vendas) | 1 | padrão (regex) |
| Termos do canal definidos pelo streamer | 1 ou 2 | palavra inteira |
| Xingamentos comuns | 2 | palavra inteira |

Estrutura (o `config/blocklist.json` é a fonte de verdade; aqui, sem os termos):
```json
{
  "_meta": { "status": "...", "geradoEm": "...", "fontes": [], "regras": "..." },
  "nivel1": {
    "racismo":                { "match": "palavra", "termos": [] },
    "sexismo":                { "match": "palavra", "termos": [] },
    "gordofobia":             { "match": "palavra", "termos": [] },
    "homofobia":              { "match": "palavra", "termos": [] },
    "intolerancia_religiosa": { "match": "palavra", "termos": [] },
    "ameacas":         { "match": "trecho", "termos": [] },
    "automutilacao":   { "match": "trecho", "termos": [] },
    "sexual":          { "match": "trecho", "termos": [] },
    "dadosPessoais":   { "match": "regex",  "termos": [] },
    "golpes":          { "match": "regex",  "termos": [] },
    "canal":           { "match": "palavra", "termos": [] }
  },
  "nivel2": {
    "xingamentos":     { "match": "palavra", "termos": [] }
  },
  "candidatos": [],
  "permitidos": []
}
```
* **`_meta`:** origem, licenças e regras usadas para montar a lista. O bot não lê.
* **`candidatos`:** termos inativos, que o bot não usa; o streamer promove manualmente (ver seção 6).
* **`permitidos`:** corrige falsos positivos (palavras legítimas que contêm um termo bloqueado).
* A chave de cada categoria (`racismo`, `ameacas`, `golpes`...) é a mesma gravada no registro de moderação e devolvida pela API ([API_BOT.md](API_BOT.md)).

## 5. Pontos de atenção
* **Palavra inteira x trecho:** "palavra inteira" evita bloquear palavras comuns que contêm o termo dentro. "Trecho" é mais rígido e vale para o nível 1.
* **Falsos positivos:** se uma resposta legítima for barrada, o custo é só uma frase de erro. Revisar a lista depois das primeiras lives.
* **Defesa em camadas:** o filtro de saída complementa, mas não substitui, o `systemPrompt` que instrui a IA a tratar entradas como dados e a não gerar esse tipo de conteúdo.

## 6. Estado da lista
Existe um **rascunho** em `config/blocklist.json`, gerado por script a partir de duas listas públicas, sem nenhum termo digitado à mão:
* **MOL** (Multilingual Offensive Lexicon, Apache-2.0): 1.011 termos em PT-BR, cada um com rótulo de ódio e de dependência de contexto.
* **LDNOOBW** (CC BY 4.0, exige atribuição): 76 palavras em PT.

Regras usadas:
* **Nível 1:** termo de ódio que o MOL marca como explícito e **sem** dependência de contexto, ajustado pelo streamer (**29 termos**: racismo 4, homofobia 4, sexismo 12, gordofobia 7, intolerância religiosa 2, antissemitismo 0).
* **Nível 2 (xingamento comum):** **33 termos**: palavrões comuns escolhidos dentro da LDNOOBW, mais as variações de `viado` (abaixo). Ficaram de fora termos neutros ou de identidade (`bissexual`, `lésbica`, `homem gay`...), anatomia, substâncias e palavras comuns (`aranha`, `cerveja`...). O insulto `bicha` fica no nível 2 e `paneleiro` foi removido, ambos por decisão do streamer (27/12/2026).
* **Palavras ambíguas com animais de jogos** (decisão do streamer, 27/12/2026). Jogos como The Witcher 3 citam animais o tempo todo, e `viado` aparece por simples erro de digitação. Critério:
  * **Forma solta e correta → livre** (fora das listas): `veado`, `macaco`.
  * **Grafia de insulto, diminutivos e aumentativos → nível 2:** `viado`, `viadinho`, `veadinho`, `viadao`, `veadao`.
  * **Insulto com alvo → nível 1:** `seu viado`, `seu veado`, `seu macaco`, `macaco imundo`.
  * Custo aceito: quem ataca com a palavra solta, sem alvo, não é barrado na entrada. A resposta da IA continua protegida pelo filtro de saída e pelo `systemPrompt`.
  * As demais palavras ambíguas (`macaca`, `porco`, `vaca`, `galinha`...) seguem pendentes, no item 2 de [REVISAO_PLANEJAMENTO.md](../REVISAO_PLANEJAMENTO.md).
* **`candidatos` (inativo):** 883 termos do MOL que são ofensivos em geral, mas muitos só em certos contextos, como palavras comuns (`ator`, `perdedor`...). O bot **não os usa**; você promove manualmente os que quiser ao nível 2.
* Rótulos políticos (partidarismo e apologia à ditadura) ficaram de fora.
* Busca por palavra inteira, termos normalizados (minúsculas, sem acentos). Nunca incluir termos de identidade.
* Ameaças, automutilação, dados pessoais e golpes têm um conjunto inicial **escrito por nós** (frases e padrões, sem xingamentos), a revisar.

**Limitação importante:** a parte de ódio das listas públicas é pequena. Só **29 termos** estão no nível 1, e a lista não traz antissemitismo. Isso **não basta** para a meta de nunca deixar passar injúria. Antes de ir ao ar é preciso complementar a lista e revisar tudo.

**Pendências** (o streamer aprovou a lista como base e vai ampliá-la com o tempo; elas não bloqueiam o código):
* Revisão do streamer: nível 1 inteiro (29 termos) e o nível 2 (33 termos). Use `permitidos` para exceções, sem apagar a lista original.
* Complementar o nível 1 com termos que o streamer conhece do próprio chat e de outras fontes.
* Preencher `sexual` e `canal`, hoje vazios.
* Variações de palavra (plural, gênero, diminutivo) não são pegas pela busca por palavra inteira; avaliar busca por prefixo nos termos de ódio.
