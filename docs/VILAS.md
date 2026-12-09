# Vilas neutras (protótipo)

Nas partidas há cinco vilas, sorteadas pela semente: duas de cada lado (`near`) e uma central (`center`), em cima da linha que divide o mapa. As regras de posição estão em [CONTRATO_MAPA.md](CONTRATO_MAPA.md). O cenário fixo dos testes (`config/map-test-01.json`) continua com quatro.
Os números ficam em `config/balance.v1.json`, em `buildings.village.tiers`.

As regras abaixo valem para o lado **sem raça**. Com raça, renda e tropas mudam, e a vila pode ser melhorada: veja [RACAS.md](RACAS.md).

## Regras

- **Neutra:** a vila tem vida e atira na unidade mais próxima que chegar ao alcance (as do meio são mais fortes e rendem mais).
- **Cai, não morre:** com a vida a zero ela troca de dono, volta com metade da vida e o vencedor escolhe.
- **Escolha definitiva:** *aliar* ou *colonizar*. A primeira escolha de um lado, em cada vila, nunca muda: se perder a vila e retomar, vale a mesma.
  Quem toma uma vila do inimigo escolhe de novo, se ainda não escolheu naquela vila.
- **Colonizar:** a vila rende moedas, madeira e pedra a intervalos fixos.
- **Aliar:** a vila entrega tropas (4 nas próximas, 8 no meio) e refaz as que morrem. Elas **não ocupam vagas** dos quartéis.
  Se a vila muda de dono, as tropas continuam do antigo dono e a vila para de repor.
- A vila de quem a tem também atira nos inimigos que chegam perto.

## IA (Fabio)

Com o exército calmo e um grupo livre (4 para vila do próprio lado, 8 para as do meio ou tomadas), ele marcha até uma posição fora do alcance, ataca a vila e escolhe: a primeira aliada, a seguinte colonizada, alternando.
`usesVillages = false` desliga isso, para comparar.

Medido em 32 partidas (seeds 500 a 515, os dois lados), líder com vilas: 18V/12D/2E contra líder sem vilas, 15V/13D/4E contra a IA antiga (sem vilas: 20/10/2, dentro da margem de erro).
A primeira vila cai por volta de 11 a 13 minutos, porque o exército só se forma nessa hora. A liga não foi retreinada com vilas.

## Fora do protótipo

Melhorias de vila para o lado sem raça (e para a IA), regeneração da vida da vila neutra e arte própria (hoje usa a casa, cinza quando neutra).

## Alcance de construção das vilas tomadas

Quem segura uma vila pode construir em até **40 casas** do centro dela (`construction.maxDistanceFromVillage`, metade dos 80 da base). Vale para colonizada ou aliada, e para casas, quartéis, torres e barricadas.

- O que for construído **só por esse alcance** fica ligado à vila. Quem tomar a vila fica com a construção, pronta ou em obra, junto com a fila de treino. O arqueiro dentro de uma torre sai antes da troca. Os construtores que estavam na obra param.
- Quem retomar a vila recebe de volta o que está ligado a ela.
- O que estiver dentro do alcance da base não muda de dono, mesmo perto da vila.
- A vila próxima fica a cerca de 43 casas da base e quase toda dentro do alcance dela, então o ganho real está nas vilas centrais (cerca de 88 e 101 casas).
- No modo de posicionar, o círculo da vila aparece ao lado do da base.
