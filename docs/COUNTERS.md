# Ciclo de forças entre as tropas

Cada tropa de combate ganha de alguma e perde para outra, então ninguém é sempre a melhor escolha e um exército misto vale mais que um de uma tropa só. As tropas especiais das raças ficam fora do ciclo.

## Quem ganha de quem (um contra um)

| Tropa | Ganha de | Perde para | Por quê |
|---|---|---|---|
| Arqueiro | Escudeiro, Lanceiro, Soldado | Cavaleiro | Alcance 4: bate no escudeiro sem tomar reflexão. Frágil (vida 10). |
| Cavaleiro | Arqueiro, Soldado | Escudeiro, Lanceiro | Rápido (movimento 6), chega no arqueiro. Bate de perto, então toma a reflexão do escudeiro e o bônus do lanceiro. |
| Escudeiro | Cavaleiro, Soldado | Arqueiro | Reflete 80% do dano de quem bate de perto e provoca quem está a 3 casas. Não causa dano. |
| Lanceiro | Cavaleiro, Soldado | Arqueiro, Escudeiro | Dano 3x contra cavaleiro (12 por golpe). Vida 15 e golpe a cada 2,5 s: dois tiros do arqueiro o derrubam. |
| Soldado | — | Todos | Tropa de número: vida 14, a mais barata (100). Perde um contra um para qualquer outra. |

O ciclo central é **Arqueiro → Escudeiro → Cavaleiro → Arqueiro**. O lanceiro é o segundo antídoto do cavaleiro e herda o ponto fraco do arqueiro. O batedor não é de combate e fica fora.

## O soldado ganha por número

- 2 soldados ganham de um lanceiro, de um arqueiro e de outro soldado.
- 3 soldados ganham de um cavaleiro com sobra.
- Para vencer de verdade é preciso montar um exército calibrado com as outras tropas.

## Exército misto

Um exército com escudeiro, arqueiro, lanceiro e cavaleiro (4 tropas) vence 5 soldados, 3 arqueiros e 3 cavaleiros. Um com 8 tropas (2 escudeiros, 2 arqueiros, lanceiro, cavaleiro e 2 soldados) vence 9 soldados, 6 arqueiros, 5 cavaleiros e 6 lanceiros.

Exceção conhecida: um exército só de escudeiros não ganha porque não causa dano, mas aguenta muito; o arqueiro continua sendo a resposta.

## Como ficou implementado

- O ciclo vem de alcance, velocidade, vida e reflexão. A única regra explícita é o dano do lanceiro contra cavaleiro (`cavalryMultiplier` em `config/balance.v1.json`).
- O lanceiro é treinado no Quartel (120 moedas, 6 s, golpe a cada 2,5 s), fica em alerta e vai na linha de frente das formações. A arte é provisória e reaproveita a do batedor, menor.
- O soldado foi enfraquecido de vida 18 / dano 5 para vida 14 / dano 4. A vida do Tengui (+20%) acompanha. Com vida 12 a IA ficava sem vitórias no teste de 20 partidas; com 14 volta a passar.
- A IA não foi alterada: ela ainda não treina lanceiros, e os soldados dela ficaram mais frágeis. Vale rodar o torneio.
- Os números estão sustentados por `src/core/systems/combatCycle.test.ts`.
