# Pelotões — desenho (frente de comandos e ações)

Estado: **desenho aprovado pelo Fabio em 2026-12-11, ainda sem implementação.** Este documento vale como contrato para as etapas de código.

## Ideia

O jogador comanda poucos grupos de 6 a 12 unidades, os **pelotões**, em vez de dezenas de unidades soltas. Para sair da base é preciso um pelotão completo (mínimo de 6). Fora da base, o jogo é tão livre quanto hoje. Isso dá espaço a planos de ataque por mais de um lado e estica as partidas.

## Regras

### Quem entra
- Entram: soldado, escudeiro, arqueiro e as unidades únicas de cada raça (Hipnotizador, Estrategista, Emboscador).
- Ficam de fora: **batedor, operário e construtor**. O batedor anda sozinho, como "lobo solitário".
- Composição livre: pelotão misto ou puro, o jogador decide.
- Tamanho: de 6 a 12 unidades.

### Como o pelotão se forma
- A primeira unidade produzida vira **comandante** do primeiro pelotão. As seguintes entram nele automaticamente, até o jogador definir outro comandante.
- **Definir como comandante** (botão numa unidade): cria um pelotão novo. As próximas unidades produzidas vão para ele.
- O jogador também pode escolher unidades e reagrupá-las à mão como achar melhor.
- **Pelotão cheio (12):** a 13ª unidade abre um pelotão novo automaticamente e vira comandante dele.
- **Comandante morto:** o membro mais antigo assume sozinho.
- **Reforço:** o pelotão que já saiu da base **não recebe reforço em campo**. Quem chega vem em pelotão novo, formado na base, que só avança ao chegar a 6. A exceção é o pelotão que **recua para a base**: ali ele volta a receber unidades novas.

### A trava
- Dentro da área da base, todos se movem livremente, em qualquer número.
- Para **sair da área da base**, o pelotão precisa ter pelo menos 6 unidades. Se não tiver, a ordem é barrada com um **aviso claro na tela**.
- A trava vale só para a saída. Depois de fora, o pelotão age como hoje, completamente livre, mesmo que caia abaixo de 6 em combate: não recua nem para sozinho.
- Batedor, operário e construtor não são afetados.

### Selecionar
- Clicar em **qualquer membro** seleciona o pelotão inteiro.
- O painel mostra o status do pelotão (ex.: "2 membros") e **um ícone por membro**: com 4 soldados, 2 escudeiros e 6 arqueiros, aparecem 4, 2 e 6 ícones. Clicar num ícone seleciona só aquela unidade.
- **Ctrl+clique** é o atalho para selecionar uma unidade individual.

### Recuar
- O painel do pelotão tem o botão **Recuar**: todos voltam para a frente da base. Quando o comandante entra na área da base, o pelotão volta a receber as unidades novas (no lugar do que recebia antes).

### Pelotão de defesa
- Todo pelotão tem o botão **Definir como defesa**. Ele segue as mesmas regras de formação (6 a 12, mesmo recebimento de unidades).
- Em defesa, o pelotão fica dentro de um raio ao redor da base. **Não sai dele, não persegue além dele.** Reage ao que entrar na área.
- Tem uma **marca visual** (escudo ou quadrado) sobre o pelotão, para o jogador saber que é de defesa.
- Para atacar, o jogador tira a função de defesa; aí a trava de 6 volta a valer para sair.
- Ao definir a defesa, os membros que estiverem fora da área voltam sozinhos para a frente da base.
- Ordens para fora da área (mover, atacar e mover, atacar alvo fora) são barradas com aviso. A reação automática da postura Alerta também não sai da área nem escolhe alvo fora dela.
- **Limite conhecido:** a perseguição própria do "atacar e mover" (marcha com combate) ainda não respeita a área; só as ordens e a postura Alerta.

## Parâmetros provisórios (a calibrar jogando)
| Parâmetro | Valor inicial |
|---|---|
| Tamanho mínimo para sair | 6 |
| Tamanho máximo | 12 |
| Raio da área da base (trava) | 30 casas (o raio de construção, 80, cobre quase metade do mapa e esvaziaria a trava) |
| Raio da área de defesa | 10 blocos da base (Fabio: "sei lá, 10") |

## IA e treino
- Etapa feita: o Fabio pode usar pelotões (`enableFabio(..., { platoons: true })`, `--pelotoes=sim` no treino); ver `docs/FABIO.md`. Ainda desligado no jogo para a IA vermelha.
- A trava e a formação automática ficam atrás de uma chave, **ligada no jogo e desligada no treino e nas ligas**, como a floresta. Assim a IA e as ligas não mudam até a frente de IA adotar pelotões.
- A IA usa os mesmos comandos; quando for a vez dela, precisará aprender a montar pelotões. Isso invalida parte do treino atual e fica com a frente de IA.

## Fora deste desenho
- Tutorial ("Deseja um breve tutorial?" antes da partida, com cartões): fica para depois.
- Relação de força entre as demais unidades: com a frente de combate. O cavaleiro já existe (ver docs/COMBAT_AND_ACTIONS.md).
- Quartéis por papel: feitos (quartel, campo de tiro e estábulo; ver GAME_RULES.md).
- Pelotões de defesa em vilas tomadas: não está neste desenho.

## Etapas de implementação (um PR por etapa)
1. **Pelotões:** dados, formação automática, comandante, seleção e painel com ícones.
2. **A trava de 6** e o aviso na tela.
3. **Defesa:** botão, raio e marca visual.
4. **Recuar** e o retorno a receber unidades.

A etapa 1 é a mais pesada, porque mexe na seleção, que o jogo todo usa.
