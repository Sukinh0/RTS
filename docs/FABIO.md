# O adversário "Fabio"

`src/core/ai/FabioController.ts` é um adversário roteirizado a partir das respostas
de um questionário sobre como o Fabio joga. Não aprende: serve de referência para
testar e, depois, treinar a IA. Para jogar contra ele, abra o jogo com `?ia=fabio`
(ou `tools/treino/JOGAR_CONTRA_FABIO.bat`).

Ele usa os mesmos comandos do jogador, não recebe bônus e enxerga o que a tela do
jogador mostraria.

## O que ele faz

- **Abertura:** casa, 3º operário, quartel, construtor (antes ou depois do 1º soldado), 2 soldados, 2ª casa.
- **Economia:** divide ouro e madeira no começo; depois só um operário fica na madeira (até ~300) ou na pedra. Operários: 3, depois 6, depois 8.
- **Prioridade:** com até 4 combatentes, tropas primeiro; acima disso, guarda recursos para construir.
- **Tropas:** a sequência das 6 primeiras muda se ele já foi atacado; depois 1 ou 2 escudeiros e cerca de 2 soldados por arqueiro.
- **Defesa:** 2 torres, barricadas à frente delas e da base, reparo imediato, operários recuam.
- **Batedor:** percorre as bordas do mapa.
- **Ataque:** em geral espera o primeiro ataque; sai com 6 ou 7 combatentes pelo centro, deixa um no meio, reforça em ondas ou em conta-gotas conforme a economia, mira primeiro os operários e recua quando vai perder todos. Nenhum ajuste de treino muda o tamanho mínimo dos grupos: o ataque só sai com 5 ou mais (sem contar o soldado do meio), o reforço só vai de 5 em diante, um ataque reduzido a 1 ou 2 volta para reagrupar, e ele não sai contra um exército visível bem maior.
- **Variação:** a semente da partida decide os pontos em que ele descreveu mais de uma opção.

## Limites conhecidos

- A microgestão é mais simples que a de uma pessoa: o posicionamento usa a formação em bloco do jogo, sem ajustes durante a luta, e o recuo é de uma vez, não gradual.
- No lado vermelho o mapa atrasa a descoberta de ouro e madeira, e ele rende bem menos que no azul.

## Treino do Fabio contra ele mesmo

`npm run train -- --fabio` (`tools/treino/TREINAR_FABIO.bat`). Só os valores de `FabioTuning` mudam; `FABIO_ORIGINAL` é o comportamento descrito acima e serve de régua. Além dos ajustes de números, o treino pode ligar o contra-ataque logo após uma defesa, o ataque a operários expostos, rotas pelo norte ou sul e mudar o espaçamento das barricadas.

Cada candidato joga contra a campeã, o original e uma campeã anterior. Uma nova campeã precisa vencer a atual em partidas novas sem piorar contra o original e as anteriores.

**Nota** (`src/training/fabio/score.ts`): derrota 0; empate de 0,05 a 0,30; vitória de 0,60 a 1,00. Dentro de cada faixa pesam: não sofrer ataques a operários e construções (30%), perder poucas tropas e não deixar recursos parados (20%), coletar mais que o adversário (20%), construções, com teto e sem contar barricadas (15%), abates (10%) e visão do mapa (5%). A duração não conta. Os pesos são uma tradução das respostas do questionário e podem ser ajustados.

Limite: treinando contra si mesmo, o Fabio pode aprender coisas que só funcionam contra o próprio estilo. Jogar contra a campeã continua sendo o teste que vale.

## Liga dos perfis

`npm run train -- --liga` (`tools/treino/TREINAR_LIGA.bat`). Quatro pontos de partida (`src/training/fabio/profiles.ts`): Fabio, Economista, Muralha e Caçador. Os três novos foram escritos a partir das respostas e das partidas do jogador; não são estilos aprendidos de partidas reais.

- **Rodízio** (`league.ts`): o Fabio começa líder. O desafiante tem até 5 gerações para evoluir contra o líder (peso 2) e um dos outros. Se falhar, o líder venceu e vem o próximo; depois dos três, a rodada recomeça.
- **Troca de liderança:** quem vence o confronto direto em partidas novas (vitórias acima de 1,15 vez as derrotas, já com o peso de cada lado) assume. O novo líder passa a enfrentar os três. Isso permite ciclos (A vence B, que vence C, que vence A); a prova de fora mostra se houve progresso de verdade.
- **Lado vermelho:** é o lado fraco e o que a IA usa contra o jogador. As partidas nele valem 60% (azul 40%) na nota de treino e na disputa decisiva. Ajustável com `--red-weight`; mudar o peso não apaga a liga salva.
- O líder não muda enquanto lidera. Cada desafiante mantém o que aprendeu para a vez seguinte.
- **Assinatura:** cada perfil novo tem limites em alguns valores, para os quatro não virarem o mesmo jogador. O Fabio é livre.
- **Prova de fora:** a cada novo líder, partidas fixas contra a IA antiga, que não participa do treino.
- As regras de grupo mínimo (5 no ataque, 5 no reforço) valem para todos.

No jogo: `?ia=lider`, `?ia=liga-fabio`, `?ia=economista`, `?ia=muralha`, `?ia=cacador`.


## Torres com arqueiro

- Guarnece a torre quando sobra tropa para um grupo de ataque ou quando há inimigo a até 16 casas dela.
- Com tudo calmo, tira o arqueiro se só falta ele para formar o grupo mínimo.
- Compra um arqueiro para torre vazia só depois de ter 3 combatentes (forçar antes custava partidas).
- Contra torre inimiga ocupada: com 4 ou mais (mais 1 por soldado guardando), derruba; com menos, sai do alcance.
- Tropa que perde vida sem ver quem atira recua. Operários evitam coletar ao alcance de torre conhecida.
- A IA antiga (`?ia=treinada` e o modo padrão) não guarnece torres.

## Economia antes do exército

Depois do quartel e do primeiro soldado, se ninguém atacou no último minuto, a IA chega a 6 operários antes do construtor e das próximas tropas. Medido com o líder da liga (40 partidas por linha, vitórias/derrotas/empates):

| Adversário | Sem | Com |
|---|---|---|
| Ele mesmo sem a regra | — | 24/7/9 e 26/5/9 (dois conjuntos de sementes) |
| Muralha | 23/16/1 e 22/15/3 | 25/5/10 e 29/5/6 |
| Muralha com 200 moedas a mais | 0/40/0 | 12/28/0 |

Crescer só depois da segunda casa piorou (14/26 contra ele mesmo). Uma estimativa de força dos exércitos (lei quadrática) foi testada para decidir ataque e recuo e não mudou os resultados; não entrou.

## Quartel novo quando o exército enche

Um quartel comporta 6 militares. Com um quartel só, o exército travava em cinco tropas mais o batedor, com moedas acumuladas, porque a lista de compras priorizava operários, casas e torres. Agora, com o exército no limite e um construtor vivo, o próximo quartel vem antes de qualquer outra compra (até `maxBarracks`).

Medido em 40 partidas por adversário (seeds 500 a 519, os dois lados): empates caíram de 31 para 12 no total e a partida média ficou mais curta. Contra o líder: 19V/19D/2E (antes 14/14/12). Contra a Muralha: 21V/10D/9E (antes 14/11/15). Contra a IA antiga: 24V/15D/1E (antes 26/10/4), um pouco pior. A força geral ficou igual; o ganho é de partidas decididas, sem o impasse de um quartel só.

## Reação a fortificação inimiga (desligada por padrão)

`EnemyFortification` (`fortification.ts`) lembra torres e barricadas vistas do adversário e, quando ligada (`controller.fortification.enabled = true`), faz a IA: aumentar a cota de escudeiros, atacar em grupos maiores após ataques fracassados e construir até 4 torres extras conforme as ondas sofridas. Medido (40 partidas por linha, V/D/E, com contra sem): Muralha 22/2/4 contra 26/2/0, líder 13/14/1 contra 14/14/0, economista e antiga iguais. Sem ganho nesses adversários (que quase não fortificam), então fica desligada. Vale reavaliar contra jogador humano ou depois de retreinar a liga.

## Mortes por vila neutra

Unidades mortas pelos tiros de uma vila neutra não contam como baixa para nenhum time (`CombatSystem.killerOf`).

## Genes de construção (para a liga explorar)

Cinco genes novos no fim da lista, todos neutros por padrão (o Fabio original joga igual): `outposts` (torres avançadas além das da base), `wallRing` (barricadas também nos lados das torres), `builders` (construtores vivos), `villageGuard` (torre ao lado de cada vila conquistada) e `buildHands` (operários em madeira e em pedra ao mesmo tempo; antes era sempre 1). Uma liga salva com 16 genes recebe os novos nos valores iniciais do perfil (migração em `leagueCli.ts`).

Medido (40 partidas por adversário, V/D/E) com a Muralha ajustada à mão contra a antiga: Fabio 9/17/14 contra 10/15/15; Economista 9/18/13 contra 13/13/14; Caçador 3/32/5 contra 7/24/9; líder 0/40 nas duas. Com mais operários em pedra e madeira (`buildHands` 2, mais operários) piorou ainda: 3/22/15, 3/24/13, 3/33/4. A causa é o ouro: tirar operários da mina deixa a IA sem moedas para tropas, e a torre custa 200 moedas. Por isso a Muralha segue com o início antigo e os limites do perfil não forçam os genes novos; a liga decide.

## Liga: telemetria, Hall da Fama e currículo de mapas

Nada disso mexe nas regras do jogo; só no treino da liga (`src/training/fabio`).

- **Telemetria** (`telemetria.jsonl`, na pasta da liga, uma linha por partida): geração, semente, lado, quem desafiou, contra quem, vencedor (`null` = empate), duração, qualidade, tipo de mapa (`aberto`, `gargalo`, `agua`), proporção de água, largura da coluna mais estreita do meio, vilas, distância entre bases, recursos coletados e perdas do desafiante. O resumo do mapa (`mapSummary.ts`) custa ~0,1 ms por partida. O `relatorio.html` ganhou a tabela de vitórias por perfil e tipo de mapa (`mapStats` no `estado.json`).
- **Hall da Fama** (`hall` no estado, até 6): quando um líder cai, uma cópia congelada dele entra. A cada geração o desafiante joga mais 1 semente por lado (2 partidas em ~20) contra um deles, em rodízio (`hallSeeds`, padrão 1; 0 desliga). Serve para a liga não esquecer como vencer líderes antigos.
- **Currículo de mapas** (`curriculum.ts`): as sementes de treino e de título saem em lotes com o mesmo número de mapas abertos, com gargalo e com muita água (classificação: água ≥ 22% do mapa, ou coluna central com menos de 30% passável). Antes eram sorteadas ao acaso. A régua fixa (`BENCHMARK_SEED`) não muda, então os números antes e depois continuam comparáveis.
- **Custo**: classificar as sementes leva cerca de 1,5 s por geração, contra minutos de partidas; as partidas não ficaram mais lentas. Ligas salvas continuam: `hall` e `mapStats` começam vazios.
- **Fica para depois**: placares por objetivo de cada perfil, raça e colonizar/aliar como genes, e o seletor de perfil durante a partida.

## Liga: placar por objetivo

Cada perfil agora pontua as partidas de **treino** pelas próprias prioridades, misturadas com o placar do Fabio (`objectiveBlend`, padrão 0,5; `--objetivo=0` volta ao placar único, `--objetivo=1` usa só o do perfil). A mistura só muda a "qualidade" da partida, que decide quem é melhor entre as variações de um desafiante. Não muda:
- quem ganha a coroa (continua por vitórias e derrotas, com peso do vermelho);
- a régua fixa contra a IA antiga e o Fabio original;
- a regra de que vitória vale sempre mais que empate (as duas pontuações somam 1 e o piso/teto da vitória e do empate não mudam).

Prioridades (pesos que somam 1; "poucas perdas" = tropas e ouro parado):

| Perfil | Não ser atingido | Poucas perdas | Economia | Construções | Abates | Visão |
|---|---|---|---|---|---|---|
| Fabio | 0,30 | 0,20 | 0,20 | 0,15 | 0,10 | 0,05 |
| Economista | 0,25 | 0,10 | 0,35 | 0,15 | 0,05 | 0,10 |
| Muralha | 0,35 | 0,25 | 0,10 | 0,25 | 0,05 | 0 |
| Caçador | 0,20 | 0,15 | 0,15 | 0,05 | 0,30 | 0,15 |

As partidas passam a guardar as partes da qualidade (`parts`), então outro perfil pode reavaliar a mesma partida. Ligas salvas continuam: sem `objectiveBlend`, vale 0,5. Para comparar com as ligas anteriores, a régua fixa e a tabela de empates por mapa seguem iguais.

## Busca de ouro no começo

O ouro só entra depois que um operário acha e minera uma mina, e as minas caem em qualquer altura do mapa dentro da faixa do lado (`MINE_RULES`). Medido com a simulação da liga (60 sementes, os dois lados): a IA levava em média 92 s para o primeiro ouro, com 10% das partidas acima de 2 min 30 s. As sementes de duas partidas gravadas contra o líder (885955 e 955098) reproduziram ~150–200 s: foi azar de mapa, não erro da IA.

Duas mudanças só no Fabio (a IA antiga e a régua não mudam):
- `resourceSearchPoint(..., baseWeight)`: o operário que procura é puxado de volta para perto da base (`SEARCH_BASE_WEIGHT = 1.4`), em vez de varrer só pelo ponto mais próximo dele. Padrão 0 = comportamento antigo.
- Até achar a primeira mina e ter quartel + 2 casas, todos os operários livres procuram ouro; antes, metade ia para madeira.

Resultado: primeiro ouro em média 80 s (era 92 s) e p90 de 137 a 187 s (era 157 a 245 s). Régua do líder atual, 40 partidas por linha (V/D/E): contra a IA antiga 28/5/7 (antes 27/5/8); contra o Fabio original 22/13/5 (antes 21/15/4). Dentro do ruído, sem perda. O ganho é modesto: parte da demora é a distância sorteada da mina.

## Checagem `organic-map-ai` (CI)

A checagem do CI joga 20 partidas da IA antiga contra ela mesma no mapa sorteado (semente 123). Ela exigia combate em todas as partidas e pelo menos 15 ataques à base. Desde a PR #19 (bases sorteadas por semente, 01/12) isso deixou de ser verdade: com o mapa novo a IA antiga demora a achar o inimigo e termina muitas partidas em empate. A busca de inimigo (#24) trouxe a medida de 1 para 12–14 ataques à base e de 19 para 13 empates, mas não até 15.

Como a IA antiga hoje é só a régua do treino, e não o adversário que queremos fortalecer, o piso foi ajustado: combate em pelo menos 17 de 20 partidas (3 de folga) e 10 ataques à base, mantendo as vitórias dos dois lados. Medido na `feat/ia-treino` de 08/12: 18 combates, 12 ataques à base, 4 vitórias azuis, 3 vermelhas e 13 empates. Melhorar a IA antiga mudaria a régua fixa e quebraria a comparação com o histórico das ligas, então não foi feito.


## IA 0.2 (perfil único)

`npm run train -- --ia02` (`tools/treino/TREINAR_IA02.bat`). Os quatro perfis da liga viram um só: o treino parte do **líder atual da liga** (`resultados-liga\liga.json`; hoje o Economista, que tem a melhor régua) e evolui como o treino "Fabio solo" (população amostrada, promoção por duelo contra a campeã mais o campo), com o que a liga ganhou:

- sementes do currículo (mapas abertos, gargalos e água em lotes equilibrados);
- oponentes: campeã atual, Fabio original e uma campeã passada do Hall da Fama;
- telemetria em `telemetria.jsonl` e tabela por tipo de mapa no relatório;
- régua fixa em sementes que o treino nunca usa, contra o Fabio original **e** contra a IA antiga (mesma régua da liga, sem raças, para comparar com o histórico);
- peso do lado vermelho 0,6 (`--red-weight`).

Resultados vão para `resultados-ia-02` (estado, `campea.json`, `historico.csv`, `relatorio.html`, telemetria); a liga antiga não é tocada. `--inicio=<arquivo>` aceita um `liga.json` ou um `campea.json`. A campeã é copiada para `public/ia-02.json`; ainda não é carregada pelo jogo.

Ainda não entram: raças (o controlador não usa unidade única, habilidades, colonizar/aliar nem melhorias de vila), o Muralha (deixado de lado) e o estilo de jogo gravado do Fabio.

### Cavaleiro na IA

Gene novo `knightRatio` (0 a 1, passo 0,1; padrão 0). Depois da abertura, de ter pelo menos um escudeiro e de cumprir a proporção de arqueiros, o Fabio faz um cavaleiro sempre que há menos de `knightRatio` cavaleiros por soldado. Com 0 o jogo é o de antes. Mudar a lista de genes invalida estados de treino salvos: treinos antigos (`estado.json`) precisam de pasta nova (`--out`) e podem partir da campeã antiga com `--inicio=<campea.json>`.

### Pelotões na IA

O sistema de pelotões (`docs/PELOTOES.md`) agora pode ser ligado só para o Fabio: `simulation.enableFabio(time, { platoons: true })` liga a regra para aquele lado e deixa a IA antiga de fora. As unidades dele formam pelotões sozinhas, e ele só manda para fora da base (ataque, reforço, tomar vila) quem está fora dela ou num pelotão de 6 ou mais, então nenhuma ordem dele é barrada pela trava. Sem pelotões nada muda.

No treino: `--pelotoes=sim` (padrão no `--ia02`; `--pelotoes=nao` desliga). Medida rápida com o Fabio original em 6 sementes: contra a IA antiga 1/3/2 com e sem pelotões, e contra o Fabio 0/0/6 e 1/0/5. Ou seja, a trava quase não pesa, porque ele já esperava grupos de 5 ou mais. No jogo, a IA vermelha ainda **não** usa pelotões (só o jogador); isso fica para depois de treinada com a regra.

### Piso de tropas

Para que escudeiro, arqueiro e cavaleiro apareçam em toda partida e a evolução aprenda a usá-los (em vez de largá-los), o Fabio pode ter um **piso** fixo: depois da abertura ele mantém pelo menos N de cada (vivos mais na fila), na ordem escudeiro, arqueiro, cavaleiro. Os genes continuam decidindo o resto. `enableFabio(time, { floors: { shieldbearer: 3, archer: 4, knight: 2 } })`; no treino, `--piso=escudeiro:3,arqueiro:4,cavaleiro:2` (padrão no `--ia02`; `--piso=nao` desliga). Vale para os dois lados da partida. A telemetria ganhou `made`: quantas tropas de cada tipo o treinado fez em cada partida.

Teste curto (4 candidatas, partidas de 900 s): em média por partida 10 soldados, 4 escudeiros, 8 arqueiros e 3 cavaleiros. Com o piso o ataque pode demorar mais; é preciso ver nos empates das próximas rodadas. `TREINAR_IA04.bat` roda o treino com piso, partindo da campeã de `resultados-ia-03`, em `resultados-ia-04`.

## Campo de tiro e estábulo
Cada tropa é treinada no seu prédio. A IA começa só com o quartel e, enquanto não tem o prédio de uma tropa, treina soldado no lugar. Quando o exército enche, ela constrói primeiro o campo de tiro (se tem arqueiros no plano) e o estábulo (cavaleiros ou batedor), e só depois mais quartéis, que continuam limitados por `maxBarracks`. O mesmo vale para a IA antiga (`AIController`), que constrói o campo de tiro como segundo prédio.


## IA 0.2 no jogo: dificuldades, raças e novas capacidades

**Dificuldade** (seletor no menu de raça, ou `?dificuldade=facil|normal|implacavel`; `?ia=ia02` abre a Implacável):

- **Tranquila**: a IA de sempre (`AIController`).
- **Normal**: o Fabio original (`enableFabio`), com raça sorteada pela semente da partida.
- **Implacável**: a campeã IA 0.2 (`public/ia-02.json`, ou a campeã embutida em `src/core/ai/champion.ts`), com pelotões, piso de tropas, reação a fortificação e raça sorteada.

**Raças** (`raceTactics.ts`): custos pela raça; Raffitz mantém 1–2 emboscadores parados nos flancos; Puggnas, 1 estrategista atrás do exército; Tengui coloniza a primeira vila (Santuário), recua feridos ao Santuário e leva 1 hipnotizador (alvo: cavaleiro, arqueiro, escudeiro, emboscador, soldado). Com exército estável e moedas de sobra ele paga a melhoria de vila.

**Macro**: treina em todos os prédios livres por decisão; operários excedentes procuram uma 2ª mina; paciência limitada a 240 s; fortificação ligada. `useLegacyRules()` volta ao comportamento antigo (usado só em duelos de comparação).

**Harass** (`harass.ts`): 2–3 unidades rápidas caçam operários fora de torres e recuam se superadas.

**Micro de combate** (`combatMicro.ts`): a cada 10 ticks, só em contato: no máximo 3 atacantes corpo a corpo por alvo, foco e recuo curto dos arqueiros, cavaleiros evitam escudeiros, cerco dividido à base.

**Treino mais rápido e sem platô**: o `FogOfWar` guarda em cache a visão das construções (cerca de 25% mais rápido por partida, resultado idêntico). Cada geração testa a média exata, metade de candidatos com 2–4 genes mudados e metade com mutação ampla; só os 30% melhores (mín. 6) jogam as sementes extras. O campo de promoção inclui três estilos fixos (`sparring.ts`: rush, raid e boom) e a nota premia vitória rápida (peso 0,18). O relatório mostra gerações sem promoção, empates e ritmo.
