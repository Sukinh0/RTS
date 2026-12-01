# Contrato do mapa (frentes de mapa e de vilas/raças)

## Regra

**Ninguém depende de coordenadas fixas.** O arquivo do mapa e `src/map/matchLayout.ts` definem regras de
posicionamento; as posições saem delas no começo de cada partida.

- **Frente de mapa:** decide onde as coisas nascem.
- **Frente de vilas e raças:** decide o que as vilas são e fazem.

## Como consultar posições

| Preciso de | Use | Não use |
| --- | --- | --- |
| Base de um time | `simulation.entities.get(`${team}-base`)` | `MAP_DEFINITION.teamStarts` ou números |
| Vilas | `simulation.villages.all()` e `stateOf(id)` (`tier`, `near`) | coordenadas de uma vila |
| Mapa da partida | `simulation.map.definition` | `MAP_DEFINITION` |

`MAP_DEFINITION.teamStarts` é só o cenário fixo dos testes de mecânica. `near` em uma vila indica de que
lado do mapa ela está, não que fica perto da base.

## Bases hoje

- Faixa de 40 colunas por lado (azul à esquerda, vermelho à direita), margem lateral 6 e vertical 12.
- 50 posições prontas por lado: 23 recuadas, 17 intermediárias, 10 avançadas. Os lados são sorteados de
  forma independente. Cada posição é uma semente própria, calculada sobre o mapa vigente.
- Clareira de 10 células; a base fica a pelo menos 16 células de uma vila.
- Madeira e pedra a até 45 passos; quando faltam, a partida ganha uma mancha extra.
- A mesma semente (`?seed=N`) gera o mesmo mapa. `?mapa=fixo` abre o cenário de testes.

## Minas hoje

- 10 por partida, sorteadas pela semente: em cada lado 2 na área de spawn (colunas 6 a 39 a partir da borda)
  e 2 na intermediária (40 a 79); 2 no meio (colunas 80 a 119, somando os dois lados).
- Sem distância garantida até a base: é sorte da semente. Ficam fora das clareiras, a pelo menos 25 células
  umas das outras e 8 das vilas, em chão aberto e alcançável.
- Para achar minas, use o terreno da partida (`simulation.map`) respeitando a névoa. As 8 minas do arquivo
  valem só para o cenário fixo.
- Operários não geram ouro parados; cada ciclo de mina paga 80.

## Ao mudar vilas, minas ou terreno

Mudar essas coisas muda as 50 posições calculadas; não é preciso editar coordenadas. Rode
`npm test`: `src/map/matchLayout.test.ts` confere se todas continuam válidas. A distância mínima de 16
às vilas usa as vilas do arquivo; se elas passarem a ser sorteadas, precisam ser resolvidas **antes** das
bases ou respeitar a mesma folga, e isso deve ser combinado entre as frentes.

Arquivos com risco de conflito entre as frentes: `config/map-test-01.json`, `src/map/MapGrid.ts`,
`src/core/game/Simulation.ts`, `src/presentation/MapScene.ts`.

## Pendência da IA (pausada)

`AIController` e `FabioController` ainda têm destinos e rotas fixos (bases antigas e pontos do meio). Em
20 partidas IA contra IA (sementes 100 a 119, até 900 s), antes: 12 com ataque à base e 8 empates; com
bases sorteadas: nenhuma com ataque à base e 20 empates. Houve combate nas 20. Treino e liga também usam
o mapa sorteado, então resultados antigos não são comparáveis.

## Conflito conhecido com `feat/racas-vilas` (visto em 2026-12-01, commit 9a719b8)

Só em `src/core/game/Simulation.ts`; quem entrar depois resolve assim:

1. Manter os métodos novos de raças (`dropOrders`, `setRace`).
2. Manter o construtor desta frente: `constructor(seed: number, enableRedAI = false)` com `super(seed)`.
   `readonly seed` fica na classe `SeededMatch`, porque o mapa é criado antes do corpo do construtor.
3. Manter as ligações novas das vilas e usar `this.villages.create(this.map.definition)` no lugar de
   `MAP_DEFINITION`.

Depois de juntar as duas, rodar a suíte completa: a combinação ainda não foi testada.

### Atualização com as minas sorteadas e sem ganho passivo

A IA contava com o ganho passivo. Falham 6 testes do Vitest e 1 do Playwright que exigem que ela se
desenvolva a partir dos recursos iniciais; eles não foram alterados. Nas mesmas 20 partidas IA x IA:
2 tiveram ataque à base, 12 tiveram combate, 18 empataram, e em 12 dos 40 lados a IA não construiu quartel.
