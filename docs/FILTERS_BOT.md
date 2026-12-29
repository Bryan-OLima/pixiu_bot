# Filtros do Bot

Três momentos de filtragem: **entrada** (o que o usuário escreve e o que entra no buffer), **saída** (o que a IA gerou) e **revisão** (o streamer decide). Revisão, alertas e registro estão em [MODERATION_BOT.md](MODERATION_BOT.md). Os valores ficam em arquivos de configuração, não no código.

**Escopo:** o filtro cuida só do que passa pelo bot (pedidos que o bot atenderia, respostas da IA e o buffer). Pedidos de quem está em opt-out, de quem não tem permissão e marcações sem ação reconhecida não são filtrados nem registrados. A moderação do chat em geral continua com o streamer, na Twitch. Ordem exata das etapas: [SPECS_BOT.md](SPECS_BOT.md), "Fluxo Técnico".

---

## 1. Níveis

| Nível | Conteúdo | Na entrada (pedido ao bot) | Na saída (resposta da IA) |
| :--- | :--- | :--- | :--- |
| **1. Tolerância zero** | Só o que é preconceito ou ataque **em 100% das vezes**: discriminação sem ambiguidade, ameaças, incentivo a automutilação/suicídio, conteúdo sexual explícito e dados pessoais | O bot **não chama a API**. A mensagem não entra no buffer. Gera registro de moderação e alerta. | Barrada automaticamente. Envia uma frase da coleção 3 de [MESSAGES_BOT.md](MESSAGES_BOT.md). Gera registro e alerta. |
| **2a. Ofensas** (`nivel2.ofensas`) | Insultos que podem ser preconceito, mas também têm uso inocente ou erro de digitação | O pedido é **segurado antes da API** e vai para a fila de aprovação. O bot avisa no chat que o pedido foi para análise (coleção 5 de [MESSAGES_BOT.md](MESSAGES_BOT.md)). Aprovado → chama a IA (e a resposta ainda passa pelo filtro de saída). Rejeitado ou expirado → recusa da persona, sem gastar API. | A resposta **fica em fila de aprovação**; o streamer aprova ou rejeita. |
| **2b. Xingamentos** (`nivel2.xingamentos`) | Palavrões comuns, não discriminatórios (leves e pesados) | Passa normalmente. Aparece como alerta na página de alertas, sem segurar nada. | A resposta **fica em fila de aprovação**; o streamer aprova ou rejeita. |
| **Livre** | Todo o resto, inclusive palavras de jogo na forma solta (`veado`, `macaco`, `bruxa`, `vaca`...) e links | Passa. | Passa. |

O comportamento de cada grupo do nível 2 na entrada vem do campo `entrada` da categoria (`segurar` ou `alertar`). Na dúvida entre nível 1 e 2, o termo vai para o nível 2: um falso positivo no nível 1 barra e alerta sem chance de revisão.

**Por que dois grupos no nível 2 (decisão do streamer, 27/12/2026):** segurar o pedido antes da API economiza chamadas que provavelmente seriam descartadas. Mas palavrão na pergunta ("porra, explica esse boss") não significa resposta ruim; segurar todo o nível 2 travaria pedidos inofensivos no meio do jogo. Por isso só as ofensas são seguradas.

## 2. Filtro de entrada
**Buffer do chat.** Esta regra é **separada da lista de bloqueio**: define só o que o bot guarda na memória do chat, sem alerta nem registro. Uma mensagem **não entra** no buffer se:
* contiver link (`http`, `www`, domínios comuns);
* for repetição exata de uma mensagem recente do mesmo usuário;
* for spam curto (`kkk`, `F`, `+1`, emotes isolados);
* vier de um bot ou do próprio bot;
* vier de **outro canal no Shared Chat** (a Twitch marca o canal de origem). Essas mensagens são ignoradas por completo: sem buffer, sem filtro e sem registro. A moderação delas é do canal de origem. Incluí-las no buffer fica no [ROADMAP_BOT.md](ROADMAP_BOT.md);
* for vazia ou só com emotes;
  * **"Emotes" aqui são só os nativos da Twitch** (decisão do streamer, 28/12/2026), detectados pela posição que a Twitch envia junto com a mensagem, sem lista. Emotes do 7TV, BTTV e FFZ ("KEKW", "OMEGALUL") chegam como texto comum e **entram no buffer** como palavras: custam pouco (corte de 150 caracteres) e a IA entende o sentido. Baixar as listas dessas plataformas fica no [ROADMAP_BOT.md](ROADMAP_BOT.md).
* contiver termo do **nível 1** (assim o resumo nunca cita esse conteúdo).

Mensagens de acionamento do bot (marcações) também não entram no buffer.

**Como ficou no código** (marco 3, 28/12/2026):
* **Spam curto:** menos de 3 letras ou números depois de tirar emotes e pontuação (`F`, `+1`, `gg`), risada (`kkkk`, `hahaha`, `rsrs`) ou um caractere repetido (`aaaa`). `KEKW` e frases curtas como `gg wp` entram.
* **Link:** `http://`, `https://`, `www.` ou palavra terminada em domínio comum (`.com`, `.br`, `.tv`, `.gg` etc.).
* **Repetição:** texto igual (depois do corte de 150) a uma mensagem do mesmo usuário que ainda está no buffer.
* **Formato enviado à IA:** uma linha por mensagem, `nome: texto`; reply vira `nome (respondendo fulano: "trecho"): texto`.
* O termo do nível 1 fora do buffer entra no marco 4, junto com os filtros.

**Pedido ao bot.** O texto depois da marcação passa pela lista antes de qualquer chamada de API, com a mesma verificação da saída (seção 3):
* Termo do nível 1 → o bot não chama a IA, grava o registro e alerta.
* Termo de `ofensas` (nível 2) → o pedido vai para a fila de aprovação **antes** da API, e o bot avisa que ele foi para análise.
* Termo de `xingamentos` (nível 2) → segue normalmente e aparece como alerta.
* Links são permitidos nos pedidos.

## 3. Como a verificação funciona (entrada e saída)
O **mesmo procedimento** vale para o pedido ao bot (entrada) e para a resposta da IA (saída). Na entrada, isso impede que ofensas disfarçadas ("v1ad0") passem sem ser seguradas, gastem API e fiquem sem registro, já que a IA raramente repete o termo na resposta.

**Dois textos por verificação** (decisão do streamer, 27/12/2026):

| Versão | O que é | Usada para |
| :--- | :--- | :--- |
| **Original** | O texto como chegou | Categorias `regex` (e-mail, CPF, celular), que dependem de dígitos e do `@` |
| **Normalizada** | Cópia transformada pelos passos abaixo | Categorias `palavra` e `trecho` |

**Passos da normalização** (só na cópia normalizada):
1. Minúsculas e sem acentos.
2. Leetspeak: `0`→`o`, `1`→`i`, `3`→`e`, `@`→`a`, `$`→`s`.
3. Letras repetidas **3 ou mais vezes** viram uma só (`porraaaa` → `porra`). Duplas ficam como estão, para não colidir com palavras legítimas (`porá` não vira `porra`; `carro` e `passa` não mudam). Custo aceito: `porraa` (só uma letra a mais) não é pego.
4. Os termos da lista passam pelos mesmos passos ao serem carregados, para os dois lados serem comparados igual.

**Nomes de usuário não são filtrados:**
* **Prefixo `@usuario`** (estilo `mention`): o filtro roda só sobre o texto gerado pela IA; o `@usuario` é acrescentado **depois**. Um nome como `merdinha123` não manda a resposta para a fila.
* **Nomes citados no texto** (ex.: num resumo): antes de filtrar, os nomes de usuário que aparecem no buffer ou no pedido são **mascarados** (substituídos por um marcador neutro só para a verificação). A IA continua podendo citar quem disse o quê; o texto enviado ao chat é o original.

**Como ficou no código** (marco 4, 29/12/2026, `src/filter/filter.ts`):
* Na cópia normalizada, toda pontuação (inclusive o hífen) vira espaço e espaços seguidos viram um. Por isso `foda-se` na lista bate com "foda se", "foda-se" e "foda... se".
* `permitidos` existe no topo do arquivo (vale para todas as categorias) e dentro de cada categoria. As palavras permitidas saem da cópia normalizada antes da busca.
* No nível 2, se o texto tiver termos dos dois grupos, vale o que **segura** (`ofensas`).
* O marcador neutro dos nomes mascarados é `usuario`. Os testes usam uma lista falsa de palavras neutras; nenhum termo real é escrito em teste.

**Na saída**, depois da verificação:
1. **Truncamento** em 500 caracteres (limite da Twitch).
2. **Resultado:** nível 1 → barrada (coleção 3); nível 2 (os dois grupos) → fila de aprovação; nenhum → enviada.

## 4. Lista de bloqueio
A lista fica em `config/blocklist.json`. Os termos exatos **não estão neste documento**.

**Origem:** uma ou duas listas públicas de PT-BR servem de base. Só entra o que se encaixa nas categorias abaixo. O streamer revisa tudo, porque conhece o chat e as gírias, e a lista cresce com o uso. As listas públicas serão avaliadas antes de uso, por qualidade e falsos positivos.

| Categoria | Nível | Tipo de busca |
| :--- | :--- | :--- |
| Ofensas discriminatórias sem ambiguidade (racismo, sexismo, gordofobia, homofobia, intolerância religiosa) | 1 | palavra inteira |
| Ameaças e violência real | 1 | trecho |
| Automutilação e suicídio | 1 | trecho |
| Conteúdo sexual explícito | 1 | trecho |
| Dados pessoais (e-mail, CPF formatado, celular com 11 dígitos) | 1 | padrão (regex) |
| Termos do canal definidos pelo streamer | 1 ou 2 | palavra inteira |
| Ofensas com uso ambíguo | 2 (`segurar`) | palavra inteira |
| Xingamentos comuns | 2 (`alertar`) | palavra inteira |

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
    "canal":           { "match": "palavra", "termos": [] }
  },
  "nivel2": {
    "ofensas":         { "match": "palavra", "entrada": "segurar", "termos": [] },
    "xingamentos":     { "match": "palavra", "entrada": "alertar", "termos": [] }
  },
  "candidatos": [],
  "permitidos": []
}
```
* **`_meta`:** origem, licenças e regras usadas para montar a lista. O bot não lê.
* **`entrada`** (só no nível 2): `segurar` (pedido vai para a fila antes da API) ou `alertar` (pedido segue e gera alerta).
* **`candidatos`:** termos inativos, que o bot não usa; o streamer promove manualmente (ver seção 6).
* **`permitidos`:** corrige falsos positivos (palavras legítimas que contêm um termo bloqueado).
* A chave de cada categoria (`racismo`, `ameacas`, `ofensas`...) é a mesma gravada no registro de moderação e devolvida pela API ([API_BOT.md](API_BOT.md)).

## 5. Pontos de atenção
* **Palavra inteira x trecho:** "palavra inteira" evita bloquear palavras comuns que contêm o termo dentro. "Trecho" é mais rígido e vale para o nível 1.
* **Falsos positivos:** se uma resposta legítima for barrada, o custo é só uma frase de erro. Revisar a lista depois das primeiras lives.
* **Defesa em camadas:** o filtro de saída complementa, mas não substitui, o `systemPrompt` que instrui a IA a tratar entradas como dados e a não gerar esse tipo de conteúdo.
* **Custo computacional:** desprezível. Checar a lista e os regex numa mensagem curta leva microssegundos; o que pesa no bot é a espera pela API.

## 6. Estado da lista
Existe um **rascunho** em `config/blocklist.json`, gerado por script a partir de duas listas públicas e ajustado pelo streamer:
* **MOL** (Multilingual Offensive Lexicon, Apache-2.0): 1.011 termos em PT-BR, cada um com rótulo de ódio e de dependência de contexto.
* **LDNOOBW** (CC BY 4.0, exige atribuição): 76 palavras em PT.

**Revisão de 27/12/2026 (decisões do streamer):**
* **Nível 1 = só certeza de ataque.** Os termos de ódio vindos do MOL davam falso positivo em live de jogo (animais, personagens, palavras comuns). Resultado:
  * **Removidos (livres):** palavras de jogo e termos comuns, como `bruxa`, `galinha`, `vaca`, `porco`, `porca`, `cachorra`, `cadela`, `piranha`, `veado`, `macaco`; e também `desequilibrada`, `histerica`, `testuda`, `rabuda`, `rolica`, `rolico`, `rapariga`, `pepa`, `pepinha`, `peppa`, `sair do armario`, `macumbeira`, `macumbeiro`, `paneleiro`.
  * **Para o nível 2 (`ofensas`, 12 termos):** `viado` e diminutivos/aumentativos (`viadinho`, `veadinho`, `viadao`, `veadao`), `bicha`, `sapatao`, `macaca`, `chita`, `puteiro`, `seu macaco`, `macaco imundo`.
  * **Sem tipo de busca "com alvo":** formas como `seu macaco` são frases fixas no nível 2.
  * **As 5 categorias de ódio do nível 1 estão vazias.** Preenchê-las com termos que são preconceito em 100% das vezes é tarefa do streamer ([TODO_USUARIO_BOT.md](../TODO_USUARIO_BOT.md), item 3). A IA não escreve termos de ódio na lista.
* **Nível 2 (`xingamentos`, 27 termos):** palavrões comuns escolhidos dentro da LDNOOBW. Ficaram de fora termos neutros ou de identidade (`bissexual`, `lésbica`, `homem gay`...), anatomia, substâncias e palavras comuns (`aranha`, `cerveja`...).
* **`golpes` removida:** links e pedidos para seguir são permitidos nos pedidos ao bot; o streamer lida com divulgação por conta própria. Links continuam fora do buffer (seção 2).
* **`dadosPessoais` com regex rígidos:** e-mail, CPF só no formato `000.000.000-00` e celular só com DDD + `9` + 8 dígitos. Evita confundir dano ou pontuação com telefone. Protege contra o bot repetir um dado pessoal num resumo.
* **`candidatos` (inativo):** 883 termos do MOL que são ofensivos em geral, mas muitos só em certos contextos, como palavras comuns (`ator`, `perdedor`...). O bot **não os usa**; o streamer promove manualmente os que quiser.
* Rótulos políticos (partidarismo e apologia à ditadura) ficaram de fora.
* Busca por palavra inteira, termos normalizados (minúsculas, sem acentos). Nunca incluir termos de identidade.
* Ameaças, automutilação e dados pessoais têm um conjunto inicial **escrito por nós** (frases e padrões, sem xingamentos).

**Revisão de 28/12/2026 (item 3 do TODO, decisões do streamer):**
* **Ameaças e automutilação:** frases ambíguas em live de jogo foram **apagadas** (`vou te matar`, `vou te achar`, `vou te pegar`, `tomara que morra`, `se mata`, `se suicida`): no nível 1 elas barrariam brincadeira sem revisão. Ficaram só as de certeza: ameaças 1 frase, automutilação 4.
* **`ofensas` passa a 22 termos:** entram `acefalo`, `anticristo`, `bichona`, `boiola`, `cachorrona`, `cusao`, `putaria` e os de carga misógina que estavam em `xingamentos` (`puta`, `biscate`, `vadia`). Pedido com eles é segurado; se aprovado, segue para a IA.
* **`xingamentos` passa a 17 termos:** saem `foda` e `corno` (elogio/brincadeira comuns, gerariam ruído de alerta) e os termos de Portugal (`cona`, `cabrao`, `colhoes`, `esporra`, `vai-te foder`).
* **`canal`:** fica para **termos específicos do canal** (nomes reais, apelidos proibidos, assuntos vetados), preenchida pelo streamer quando quiser. Nível 1: barra sem revisão.
* **Para o código (marco 4):** termos com hífen (`foda-se`) também devem bater sem o hífen ("foda se").

**Limitação importante:** o nível 1 não tem nenhum termo de discriminação até o streamer preenchê-lo. Até lá, ataques discriminatórios só são pegos se estiverem em `ofensas` (nível 2: pedido segurado e resposta na fila).

**Pendências** (não bloqueiam o código):
* Preencher as 5 categorias de ódio do nível 1 com termos que são preconceito em 100% das vezes.
* Preencher `sexual` e `canal`, hoje vazios.
* ~~Revisar `ofensas` e `xingamentos`.~~ Feito em 28/12/2026 (22 e 17 termos). Use `permitidos` para exceções.
* Variações de palavra (plural, gênero, diminutivo) não são pegas pela busca por palavra inteira; avaliar busca por prefixo nos termos de ódio.
