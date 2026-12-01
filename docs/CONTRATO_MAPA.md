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

## Água hoje

- 6 modelos com 3 versões cada (`1A` a `6C`): golfo sul, golfo norte, golfo diagonal, dois mares, mares nos
  cantos e rio. A semente sorteia o modelo (mesma chance para os 6) e depois a versão.
- Cada versão traz a água e as manchas de floresta, pedra e montanha já acomodadas em volta dela. A posição
  das montanhas é provisória: elas serão revistas em uma etapa própria.
- `?agua=3C` abre uma versão específica para teste (a semente continua valendo para bases, vilas e minas).
  Gravações guardam só a semente: uma partida aberta com `?agua=` não se reproduz só por ela.
- A água é pintada depois das clareiras: base e vila nunca abrem buraco no mar. A base fica a pelo menos 6
  células da água e a vila a pelo menos 1.
- Dados em `config/water-maps.v1.json`, gerados por `python3 scripts/generate-water-maps.py` (requer numpy e
  scipy). Não edite o JSON à mão. A versão da partida está em `simulation.map.definition.waterId`.
- O cenário fixo de testes não muda.
- Pontos que a IA procura por posição proporcional ao mapa (`src/core/ai/mapPoints.ts`) podem cair na água.

## Bases hoje

- Faixa de 40 colunas por lado (azul à esquerda, vermelho à direita), margem lateral 6 e vertical 12.
- 50 posições prontas por lado: 23 recuadas, 17 intermediárias, 10 avançadas. Os lados são sorteados de
  forma independente. Cada posição é uma semente própria, calculada sobre o mapa vigente.
- Clareira de 10 células.
- Madeira e pedra a até 45 passos; quando faltam, a partida ganha uma mancha extra.
- A mesma semente (`?seed=N`) gera o mesmo mapa. `?mapa=fixo` abre o cenário de testes.

## Minas hoje

- 10 por partida, sorteadas pela semente: em cada lado 2 na área de spawn (colunas 6 a 39 a partir da borda)
  e 2 na intermediária (40 a 79); 2 no meio (colunas 80 a 119, somando os dois lados).
- Sem distância garantida até a base: é sorte da semente. Ficam fora das clareiras, a pelo menos 25 células
  umas das outras, em chão aberto e alcançável. Podem ficar perto de uma vila, só não em cima dela.
- Para achar minas, use o terreno da partida (`simulation.map`) respeitando a névoa. As 8 minas do arquivo
  valem só para o cenário fixo.
- Operários não geram ouro parados; cada ciclo de mina paga 80.

## Ao mudar vilas, minas ou terreno

Mudar o terreno muda as 50 posições calculadas; não é preciso editar coordenadas. Rode `npm test`:
`src/map/matchLayout.test.ts` confere as regras de bases, vilas e minas. As regras ficam em `SPAWN_RULES`,
`VILLAGE_RULES` e `MINE_RULES`.

Arquivos com risco de conflito entre as frentes: `config/map-test-01.json`, `src/map/MapGrid.ts`,
`src/core/game/Simulation.ts`, `src/presentation/MapScene.ts`.

## Vilas hoje

- 5 por partida, sorteadas pela semente: 2 simples (`near`) de cada lado e 1 central (`center`).
- Laterais: inteiras entre as colunas 40 e 79, contadas da borda do próprio lado. As duas do mesmo lado
  ficam entre 60 e 80 células uma da outra (de borda a borda); não há distância mínima entre lados nem até a central.
- Central: em cima da linha que divide o mapa, em qualquer altura.
- Todas: margem 6 em cima e embaixo, pelo menos 20 células das duas bases (de borda a borda) e uma área
  limpa de 4 células em volta.
- Ids: `village-blue`, `village-blue-2`, `village-red`, `village-red-2`, `village-center`. O número não
  indica norte ou sul.
- As 4 vilas do arquivo (com `village-center-1` e `village-center-2`) valem só para o cenário fixo dos testes.
- Ordem do sorteio: água, bases, vilas, minas e, por último, os reforços de madeira e pedra.

## Ouro

- Operário só gera ouro trabalhando em mina; não há ganho passivo por operário parado.
- A renda das vilas (inclusive a melhoria "mina") continua funcionando normalmente.

## IA e o mapa sorteado

`AIController` e `FabioController` não usam mais destinos fixos de base: sem base inimiga à vista, procuram na faixa do lado dela (`src/core/ai/mapPoints.ts`), e as rotas do batedor e do meio do mapa são calculadas pelo tamanho do mapa. Em 20 partidas IA contra IA (sementes 100 a 109, 900 s) voltaram os ataques à base (3 por partida do azul e 11,6 do vermelho) e os empates caíram de 20 para 12. Treino e liga anteriores foram feitos em outro mapa e outras regras: refazer antes de comparar.

Estão pausados (`skip`, com o motivo no código) 6 testes do Vitest e 1 do Playwright que exigem que a IA
se desenvolva a partir dos recursos iniciais. **Reativar quando a IA voltar:** `AIController.test.ts` (4),
`AIStrategy.test.ts` (1), `tournament.test.ts` (1) e `playtest-regressions.spec.ts` (1). Para achar
todos, procure por `PAUSADO:`.

## Junção com raças e vilas

A base já tem as duas frentes (PR #20). A junção com as minas sorteadas não teve conflito.
