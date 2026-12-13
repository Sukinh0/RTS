# Multiplayer 1x1

Desenho: **lockstep**. As duas máquinas rodam a mesma simulação e trocam só as ordens dos jogadores.

## Etapas

1. **Ordens e verificação (feita)** — toda ordem da tela é um dado (`PlayerOrder`) e passa por uma única porta
   (`MapScene.send` → `applyOrder`); `stateHash` resume o estado; `replayMatch` repete a partida pelas ordens.
2. **Jogar de vermelho (feita)** — `?lado=vermelho` troca o lado do jogador; câmera, névoa, seleção, minimapa,
   avisos e resultado seguem o lado escolhido.
3. **Lockstep local (feita)** — duas abas do mesmo navegador: `?sala=teste` (azul) e
   `?sala=teste&lado=vermelho`. A ordem roda 4 passos (~130 ms) à frente; a recusa aparece quando ela roda.
   O código da sala define a semente do mapa. `Room` fala por um `Channel`, que a etapa 4 troca pelo servidor.
4. Servidor de WebSocket com sala por código (o GitHub Pages só hospeda arquivos).
5. Queda, reconexão e desistência.

## Pendências conhecidas

- `Math.hypot` pode diferir no último dígito entre navegadores. Os testes rodam só no Node: comparar o
  `stateHash` entre navegadores na etapa 4.
- No lockstep cada máquina conhece o mapa inteiro: a névoa pode ser burlada por quem mexer no navegador.
