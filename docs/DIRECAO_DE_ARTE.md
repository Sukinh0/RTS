# Direção de arte — frente de arte

Branch `feat/arte`, a partir de `feat/ia-treino`. Escopo: aparência, legibilidade, menus e interface.
Regras de jogo, IA, treino, geração de mapa e balanceamento pertencem a outras frentes.

## Base visual

- Pacote: **Tiny Swords (Free Pack), de Pixel Frog**. Crédito exibido na ajuda e na tela de resultado.
- Pixel art sem filtro bilinear. Escalas e âncoras em `src/presentation/VisualRegistry.ts`.
- HUD e menus: madeira e pergaminho (`--ink`, `--parchment`, `--timber` em `src/style.css`;
  recortes em `src/presentation/hudArt.ts`). Tela nova usa a mesma base.
- Tudo precisa continuar legível **sem o pacote instalado** (cores e iniciais de reserva).

## Licença

- O ZIP e os PNGs, originais ou alterados, **não entram no repositório**, que é público.
  Variações são geradas por script na máquina de quem compila, como em `scripts/recolor-builder.py`.
- [ASSET_INTEGRATION.md](ASSET_INTEGRATION.md) registra: uso pessoal e comercial e modificação
  permitidos, crédito opcional; redistribuir, revender ou reempacotar os arquivos é proibido.
- [TINY_SWORDS_AUTO_DEPLOY.md](TINY_SWORDS_AUTO_DEPLOY.md) pede confirmação com o autor antes de
  publicar uma versão web aberta com os PNGs.

## Raças

Mecânicas em [RACAS.md](RACAS.md). A aparência segue o compêndio de lore do projeto (Cânone V1, mantido
fora do repositório). A cor da raça identifica menus e marcadores, nunca o time.
Emblemas originais em `src/presentation/raceEmblems.ts`.

| Raça | Cor | Aparência no compêndio | Emblema | Direção para as unidades (proposta) |
| --- | --- | --- | --- | --- |
| Raffitz | `#9a501f` cobre | ~1,50 m, corcunda, focinho de rato, presas Orc, óculos contra a luz, marcas de piche e cinzas, armas tortas | rato com presas e óculos | Emboscador: baixo, óculos, marcas escuras, adaga torta |
| Tengui | `#644488` violeta | humanoides com pelos, orelhas e cauda de lobo, mantos leves; hipnose só em alguns | seis caudas de Rama e a lua | Hipnotizador: manto, orelhas e cauda, olhos acesos |
| Puggnas | `#44693a` verde | humanos loiros, pele bronzeada, olhos verdes; força estratégica | olho verde com ampulheta | Estrategista: cabelo loiro, estandarte ou mapa, sem arma pesada |

Pontos que o compêndio deixa em aberto (significado das marcas, ancestralidade divina, destino de
Rama) não viram afirmação em arte nem em texto do jogo.

## Fluxo de telas

Menu principal (`mainMenu.ts`) → escolha de raça (`racePicker.ts`) → partida. Navegador automatizado
e `?raca=` pulam as duas telas; `?escolher` as força. "Jogar novamente" recarrega e volta ao menu.

## Unidades únicas

Pintadas em `src/presentation/unitVariants.ts` quando o jogo carrega, sobre folhas do pacote. Nenhum
PNG derivado é gravado. A roupa mantém a cor do time; os retratos do HUD usam o mesmo pintor.

| Unidade | Folha base | Alterações |
| --- | --- | --- |
| Emboscador | Pawn com faca | cabeça redesenhada de Orc e rato, projetada à frente: pelo cinza-esverdeado, presas, orelha rasgada, óculos, capuz de couro, trouxa de sucata, lenço do time, cauda e lâmina enferrujada |
| Hipnotizador | Monk | pelagem violeta-escura, orelhas e cauda de lobo, olhos acesos |
| Estrategista | Pawn | cabelo loiro, pele bronzeada, olhos verdes, diadema, capa verde, mapa enrolado e estandarte do time com o olho |

A pintura se ancora no rosto (no Monk, no topo da cabeça). Se uma versão futura do pacote mudar a
paleta e a cabeça não for encontrada, o quadro fica sem alteração. Sem o pacote, valem os marcadores
desenhados por código.

## Vilas e santuário

`src/presentation/villageArt.ts` compõe a vila em tempo de execução com peças do pacote. O estado se lê
pela silhueta (as peças próprias de cada povo, desenhadas por cima, ficam em `villageRaceArt.ts`); a bandeira (cor e emblema) diz a raça. O telhado segue a cor do time.

| Estado | Desenho |
| --- | --- |
| Neutra | três casas cor de pedra, sem bandeira, contorno claro |
| Tomada, sem escolha | três casas na cor do time e bandeira com "?" |
| Raffitz colonizada (Escavação) | guincho de mina com roldana sobre boca iluminada, carrinho de ouro, lampiões |
| Raffitz aliada (Bando) | vigia torta com telhado de sucata, paliçada e lanças tortas |
| Tengui colonizada (Santuário) | templo ao centro com lanternas violeta |
| Tengui aliada (Discípulos) | campo de arco, casas e lanças fincadas |
| Puggnas colonizada (Tributo) | torre de comando com agulha, o olho no topo, estandartes, baús e moedas |
| Puggnas aliada (Vassalos) | quartel com estandartes verdes, escudos e lanças |
| Sem raça, colonizada | aldeia com um monte de ouro |

O círculo de cura (`sanctuaryArt.ts`) tem borda violeta com chamas espirituais; a cada pulso uma onda
verde com cruzes corre do centro à borda. Segue mostrando só os círculos do jogador.

## Barricada, mina de vila e obras

- **Barricada** (`BarricadeVisuals.ts`): estacas afiadas com o veio da House3, uma textura por combinação de
  vizinhos, na escala de pixel do pacote.
- **Mina de vila** (`worksArt.ts`): boca escorada entre rochas do pacote, ouro e flâmula na cor do time.
- **Obras de melhoria:** três construtores com a animação de martelo do pacote, andaime aberto no meio e
  barra de progresso, sem a moldura amarela.

## Tela de resultado

Pedido: visual, com ícones, e pouco denso em números. `resultScreen.ts` mostra o duelo dos castelos (o
vencedor coroado, o outro em ruínas com fumaça), a duração, três destaques (combate, exército e economia)
e cinco barras de disputa com ícone. A tabela completa fica recolhida em "Ver todos os números". Os lados
se chamam "Você" e "Inimigo", porque o time azul usa a arte amarela.

## Minimapa

- Bases e vilas viram marcas grandes com contorno escuro, na cor de quem as controla (azul, vermelho, bege para neutra). Base tem moldura clara e miolo escuro; vila tem faixa de telhado.
- Vilas já vistas ficam no minimapa, esmaecidas, quando saem da visão. Só se guarda o que já foi revelado, então a névoa continua valendo.
- Alerta de ataque: um pulso (vermelho para estrutura, âmbar para tropa) aparece onde algo do jogador é atingido. Golpes na mesma região de 10 células viram um pulso só, com no máximo 8 ao mesmo tempo, e ele some em ~2 s sem novos golpes.
- Código em `Minimap.ts`; o `MapScene` só avisa o golpe com `ping()`. Só apresentação.
## Feedback de combate

- Golpe em unidade: rajada de faíscas âmbar com núcleo claro (`burst`), junto da marca de impacto que já existia.
- Queda de unidade: estilhaços de tecido na cor do time, azul/amarelo ou vermelho (`shards`), junto da poeira.
- Golpe em estrutura: lascas que caem com gravidade (`chunks`), junto dos detritos.
- Tudo parte da posição do evento, sem estado por partícula, e passa pelo mesmo limite e pela mesma névoa dos outros efeitos (`addWorldEffect`).
- Número de dano: golpe em unidade mostra o valor em pixels (fonte 3x5 desenhada com retângulos), sobe cerca de 11 px e some em 0,72 s. Vermelho-claro quando é tropa sua que apanha, amarelo-claro quando é inimiga. Só unidades (estruturas não mostram), no máximo 99, e flecha só mostra quando chega ao alvo.
- Código em `src/presentation/combatFx.ts`. Só apresentação: não toca em simulação, IA ou balanceamento.

## Primeiros passos

- Cartão pequeno no canto superior esquerdo, com 5 passos e ícones do pacote: selecionar um operário, coletar, construir um quartel, treinar tropas e vencer um combate.
- Cada passo se marca sozinho, lendo os números da partida (nada é enviado ao jogo); o passo atual fica destacado com a dica. Ao terminar, o cartão some.
- O jogador pode fechar no X e ele não volta (guardado no navegador). Não aparece em `?noai`, `?sandbox` e `?fxdebug`; `?dicas=1` força e `?dicas=0` desliga.
- Em telas pequenas some a dica de cada passo, e em telas muito pequenas o cartão não aparece.
- Código em `firstSteps.ts`. Só apresentação.

## Guia rápido (ajuda)

- O "?" abre um guia por ícones em vez de uma lista de texto: três cartões de mouse (clique, arrastar, botão direito), teclas em fichas (ordens das tropas, grupos e câmera) e seis tropas com o ícone do pacote e uma frase curta.
- As frases das tropas seguem as regras do jogo (`GAME_RULES.md`); nenhum número de balanceamento aparece na tela.
- Botão "Rever primeiros passos": traz de volta o cartão de primeiros passos depois de fechado.
- Código: o guia é HTML estático em `index.html`; o botão de rever está em `setupHelpControls` (`MapScene.ts`). Só apresentação.

## Painel de seleção

- A linha de texto ("HP 10/22 · Parado · Alerta") virou um bloco visual: barra de vida com o número (verde, âmbar e vermelha por faixa), fichas com ícone para estado (parado, movendo, em combate, construindo, minerando, coletando) e para a postura, e fichas extras para habilidades (Emboscador escondido, Hipnotizador recarregando).
- Estrutura em obra mostra uma barra de progresso. Quartel ou casa com treino mostra a barra da unidade que está sendo treinada e os ícones da fila. Torre mostra se tem ou não arqueiro.
- Seleção de várias unidades mostra os ícones por tipo, com a contagem.
- O texto antigo continua na página, oculto, para leitores de tela e testes. O bloco só é refeito quando algo visível muda.
- Código: `selectionVisual.ts`; o `MapScene` só descreve a seleção. Só apresentação.

## Menu de pausa

- Botão ⏸ no topo e tecla Esc (quando não há seleção nem comando para cancelar) abrem o menu; Esc de novo continua.
- A pausa só zera a velocidade da simulação (`gameSpeed = 0`) e devolve a velocidade anterior ao continuar. Nenhuma regra, IA ou balanceamento muda.
- Cartão de papel e madeira, no mesmo estilo do HUD: Continuar, Som e Reiniciar (pede confirmação).
- Fim de jogo continua sendo a tela de resultado (castelos, medalhas e barras).

## Exército Raffitz

- As quatro tropas comuns (soldado, escudeiro, arqueiro e batedor) ganham a mesma pegada do Emboscador, pintadas por código sobre o Tiny Swords (nada derivado é versionado): pelo cinza-esverdeado, focinho com presas, orelhas rasgadas, óculos e cauda rosa.
- Soldado e escudeiro usam a cabeça do Emboscador sob um capacete de ferro amassado, com o penacho na cor do time; arqueiro e batedor, sob capuz de couro.
- Armas ficam enferrujadas; escudo, tecido e lenço mantêm a cor do time.
- Aparece para qualquer equipe que jogue de Raffitz.

## Exército Tengui

- Toda a linha regular (`soldado`, `escudeiro`, `arqueiro`, `lanceiro`, `cavaleiro`, `batedor` e `operário`) é pintada por código em `src/presentation/tenguiVariants.ts` sobre as folhas do Tiny Swords, sem versionar PNGs derivados.
- Todos compartilham a anatomia lupina do Cânone V1: pelagem violeta-noturna, orelhas pontudas atentas, focinho projetado e suíças em cinza-lavanda claro com nariz lupino preto, cauda de lobo com ponta clara lunar, olhos focados (sem o amarelo da hipnose, exclusivo do Hipnotizador) e mantos leves na cor do time.
- O **Escudeiro** assume postura ereta e equilibrada atrás de um escudo torre vertical com aro e bossa de aço lunar; o **Batedor** substitui a lança por um mastro alto com bandeira bipartida da lua crescente na cor do time e cachecol ao vento (separando a leitura do **Lanceiro**, de lança com guarda de aço lunar); o **Cavaleiro** veste diadema crescente, capa longa violeta-escura e insígnia lunar no escudo; e o **Operário** usa túnica leve de trabalho e picareta de aço lunar.
- Aparece tanto para o jogador quanto para o oponente (online ou IA) que jogue de Tengui, incluindo os ícones e retratos do HUD.

## Exército Puggnas

- Toda a linha regular (`soldado`, `escudeiro`, `arqueiro`, `lanceiro`, `cavaleiro`, `batedor` e `operário`) é pintada por código em `src/presentation/puggnasVariants.ts` sobre as folhas do Tiny Swords, sem versionar PNGs derivados.
- Todos compartilham os traços do Cânone V1: pele marrom-bronzeada escura, cabelos loiros dourados, olhos verdes esmeralda ampliados para leitura no mapa e acabamentos em verde Puggnas e dourado, preservando a cor do time.
- O **Cavaleiro** cavalga um corcel de guerra castanho com chanfro de aço, manta na cor do time com borda verde e ciclo de galope/carga por quadro, usando diadema dourado, capa verde e escudo com o Olho Verde; o **Escudeiro** empunha um escudo torre vertical do Olho Verde; o **Lanceiro** usa elmo aberto e alabarda de aço e ouro; e o **Batedor** carrega o estandarte do Olho Verde com cachecol verde ao vento.
- Aparece tanto para o jogador quanto para o oponente (online ou IA) que jogue de Puggnas, incluindo os ícones e retratos do HUD.

## Painel de comandos (embaixo)

- Construir fica só na base: operário e construtor não têm mais Casa, Quartel, Barricada ou Torre. Clicar no operário mostra a dica "Para construir, clique na base"; os botões da base mostram custo e tooltip.
- O construtor escolhido é o livre mais próximo; quem acabou de andar (e recusaria a ordem) fica por último.
- Nada de rolar para achar botão: o painel é dividido em grupos lado a lado (Ordens, Pelotão, Formação, Safe point).
- Pelotão: os membros viram ícones de 28 px numa fileira só (comandante com estrela, tooltip com o nome; clique seleciona o membro), com Recuar, Defender, Comandante e Formar logo abaixo.
- Testes: `tests/e2e/command-panel.spec.ts` garante que um pelotão de 12 cabe sem corte em 1366x768 e 1920x1080.

## Regras aprovadas

- Cada povo precisa de um marco visual grande, legível de longe; pode redesenhar por cima das peças do
  pacote. Os Tengui são a referência.
- O redesenho preserva o traço do Tiny Swords: pixel duro, contorno azul-escuro de 3 px, sombreado chapado,
  e madeira, pedra, ouro e telhado vindos das peças do pacote (`villageDraw.ts`). Formas lisas em cor
  chapada, sem textura, foram rejeitadas nas vilas.

## Lacunas

- Lista de produção de um pacote de arte próprio (ainda sem decisão de sair do Tiny Swords).

## Convivência com outras frentes

`MapScene.ts`, `style.css` e `index.html` são compartilhados. Fazer entregas pequenas e atualizar a
branch a partir de `feat/ia-treino` antes de cada PR.
