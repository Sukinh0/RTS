# Multiplayer 1x1

Desenho: **lockstep**. As duas máquinas rodam a mesma simulação e trocam só as ordens dos jogadores.

## Etapas

1. **Ordens e verificação (feita)** — toda ordem da tela é um dado (`PlayerOrder`) e passa por uma única porta
   (`MapScene.send` → `applyOrder`); `stateHash` resume o estado; `replayMatch` repete a partida pelas ordens.
2. **Jogar de vermelho (feita)** — `?lado=vermelho` troca o lado do jogador; câmera, névoa, seleção, minimapa,
   avisos e resultado seguem o lado escolhido.
3. Lockstep local (duas abas) — a ordem roda alguns passos à frente; o passo só avança com as ordens dos dois.
   O retorno na tela ("ordem recebida" ou recusada) passa a vir quando a ordem roda.
4. Servidor de WebSocket com sala por código (o GitHub Pages só hospeda arquivos).
5. Queda, reconexão e desistência.

## Pendências conhecidas

- `Math.hypot` pode diferir no último dígito entre navegadores. Os testes rodam só no Node: comparar o
  `stateHash` entre navegadores na etapa 3.
- Pausa, velocidade e sandbox precisam ser desligados numa partida multiplayer.
- No lockstep cada máquina conhece o mapa inteiro: a névoa pode ser burlada por quem mexer no navegador.
