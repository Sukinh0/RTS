# Arte própria: lista de produção

Este documento serve para **decidir**, não para começar. Ainda não há decisão de sair do Tiny Swords. A recomendação atual continua sendo o modelo híbrido (pacote + arte pintada por código), como descrito em [DIRECAO_DE_ARTE.md](DIRECAO_DE_ARTE.md). A lista abaixo dimensiona o trabalho para o dia em que a decisão for tomada.

As quantidades de peças vêm do jogo (unidades, construções e raças existentes). Os números de animações e os totais são **estimativas de planejamento**, não medidas: o pacote atual usa uma vista lateral com espelhamento, e foi essa a base da conta.

## O que o jogo tem hoje

- **Unidades (9):** operário, construtor, soldado, escudeiro, batedor, arqueiro e as três únicas (Emboscador, Hipnotizador, Estrategista).
- **Construções (7):** base, casa, quartel, barricada, torre, mina de ouro e vila.
- **Raças (3):** Raffitz, Tengui e Puggnas, cada uma com emblema, unidade única e vilas próprias.
- **Vilas:** 3 estados (neutra/vila, colonizada, aliada) e peças próprias por raça (escavação, toca, posto de comando, santuário, bandeiras de vassalos).
- **Interface:** ícones de recursos e ações (cerca de 12), painéis de madeira e papel, 3 cursores, emblemas das raças, marcas do minimapa.
- **Terreno e decoração:** blocos de terreno, árvores, pedras, ouro e troncos.

## Peças a produzir (estimativa)

| Grupo | O que precisa | Estimativa |
| --- | --- | --- |
| Unidades | parada, andar, ataque e queda para cada uma; extras: operário carregando (madeira/ouro), construtor com martelo, arqueiro com flecha, Hipnotizador conjurando, Emboscador escondido | 9 unidades, cerca de 40 a 50 faixas de animação |
| Cores de time | recolorir por paleta, não redesenhar | 2 cores por peça, sem trabalho extra de desenho |
| Construções | uma imagem por construção, estado em obra e estado destruído | cerca de 20 a 25 imagens |
| Barricada | peças que se encaixam em linha (reta, cantos, pontas) | cerca de 6 a 8 peças |
| Vilas e raças | peças por raça, 3 estados, santuário, estandartes | cerca de 25 a 30 peças |
| Interface | ícones, painéis, cursores, emblemas, menu | cerca de 25 a 30 peças |
| Terreno | blocos que se emendam, bordas, água, falésia | cerca de 40 peças |
| Decoração e recursos | árvores, pedras, ouro, troncos, arbustos | cerca de 20 peças |

Total aproximado: **200 peças**, das quais as animações de unidades são a parte mais cara e a mais difícil de manter coerente.

## O que fica em código

Efeitos de combate, minimapa, resultado, primeiros passos, brilho do santuário e iluminação continuam sendo desenhados por código. Não entram na produção de arte e não dependem de pacote.

## Ordem sugerida

1. **Decisões antes de desenhar (1 a 2 dias).** Tamanho de quadro (o pacote usa 192 px para unidades), contorno de 3 px azul-escuro `(22, 28, 46)`, sombreado em faixas, paleta curta por raça e por time. Isso vira um guia de estilo de uma página.
2. **Piloto pequeno.** Uma raça só: Raffitz (Emboscador animado, vila "Escavação" e emblema). Mede o custo real por peça e mostra se o resultado se mistura com o resto do jogo ou destoa.
3. **Trocar primeiro o que hoje depende de pixels do pacote.** Unidades únicas e vilas de raça são as mais acopladas, porque são pintadas por cima do Tiny Swords.
4. **Unidades comuns, depois construções e interface.**
5. **Terreno por último.** É o maior volume e o que menos carrega identidade, então vale deixar o pacote atual segurando o fundo.

Cada etapa entra sozinha: o jogo carrega a arte nova quando ela existe e mantém a atual (e os marcadores desenhados) quando não existe, então nunca fica parte do jogo sem imagem.

## Riscos

- **Mistura de estilos.** Peças próprias ao lado do Tiny Swords chamam atenção se o traço não for parecido. Foi isso que aconteceu com as vilas lisas: o jogo perdeu a textura do pacote. O piloto existe para testar isso cedo.
- **Leitura para quem testa.** A escolha do Tiny Swords veio para que testadores de fora entendessem as peças de relance. Arte própria precisa manter silhuetas e cores claras por tipo de unidade.
- **Custo de animação.** Animar costuma consumir mais do que desenhar parado. Contratar um artista de pixel art para as animações é a opção mais provável.
- **Licença.** A regra atual (nunca versionar o ZIP nem as imagens do pacote) vale só para o Tiny Swords. A arte própria pode ser versionada, mas vale combinar isso com o artista por escrito. A licença do pacote também deve ser conferida na página do autor antes do lançamento; não foi verificada de forma independente aqui.

## Decisão pendente

Seguir no modelo híbrido ou abrir o piloto com a Raffitz. Enquanto isso não for decidido, nada desta lista é executado.
