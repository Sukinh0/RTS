# Multiplayer 1x1

Desenho: **lockstep**. As duas máquinas rodam a mesma simulação e trocam só as ordens dos jogadores.

## Etapas

1. **Ordens e verificação (feita)** — toda ordem da tela é um dado (`PlayerOrder`) e passa por uma única porta
   (`MapScene.send` → `applyOrder`); `stateHash` resume o estado; `replayMatch` repete a partida pelas ordens.
2. **Jogar de vermelho (feita)** — `?lado=vermelho` troca o lado do jogador; câmera, névoa, seleção, minimapa,
   avisos e resultado seguem o lado escolhido.
3. **Lockstep local (feita)** — duas abas do mesmo navegador: `?sala=teste` (azul) e
   `?sala=teste&lado=vermelho`. A ordem roda alguns passos à frente; a recusa aparece quando ela roda.
   O código da sala define a semente do mapa. `Room` fala por um `Channel`.
4. **Servidor de salas (feita)** — `server/relay.mjs` repassa as mensagens entre os dois lados de uma sala. No
   Docker (Coolify) ele roda ao lado do nginx, em `/salas`; em `npm run dev` roda junto do Vite. No menu:
   "Jogar com um amigo". No online a ordem roda 6 passos (~200 ms) à frente. O GitHub Pages não tem salas.
5. **Queda, volta e desistência (feita)** — o cliente reconecta sozinho e os dois lados reenviam os turnos
   perdidos; uma página recarregada recebe o histórico de ordens e refaz a partida. "Desistir" é uma ordem como
   as outras. Depois de 60 s sem o adversário, quem ficou pode encerrar com vitória. Cada aparelho guarda a última partida (12 h): se os dois fecharem o jogo, o menu mostra
   "Retomar partida online". Travamentos, erros e tela em segundo plano aparecem no log do servidor.

## Pendências conhecidas

- As distâncias da simulação usam `euclid()` (`Math.sqrt`, igual em todo navegador), nunca `Math.hypot`.
- No lockstep cada máquina conhece o mapa inteiro: a névoa pode ser burlada por quem mexer no navegador.
