# Raças, santuário, melhorias de vila e unidades únicas

Os números ficam em `config/races.v1.json` (raças, vilas por raça, santuário, melhorias e regras das unidades únicas) e em `config/balance.v1.json` (vida, custo e treino das unidades).

## Escolha

A raça é escolhida numa tela antes da partida e não muda. `?raca=raffitz|tengui|puggnas|nenhuma` escolhe direto; `?escolher` força a tela em navegador automatizado.
A IA joga **sem raça**. Sem raça, unidades e efeitos de vila funcionam como antes, e as melhorias de vila não aparecem.
A gravação da partida guarda `racas: { azul, vermelho }` no cabeçalho. As ordens novas (melhoria e hipnose) entram na gravação como as demais.

## Bônus

| Raça | Bônus |
| --- | --- |
| Raffitz | Mina de ouro e coleta de madeira e pedra 25% mais rápidas. Caminhada e renda de operário parado não mudam. |
| Tengui | Soldado, arqueiro, escudeiro e batedor com 20% mais vida e 20% mais caros. |
| Puggnas | Construções 25% mais baratas (arredondado para cima) e com 25% mais visão. Não vale para reparo nem para melhorias de vila. |

## Vilas por raça (próxima / central)

Colonizar paga a cada 10 s, em ouro, madeira e pedra. Tropas aliadas não ocupam vagas.

| Raça | Colonizar | Aliar: tropas | Reposição | Particularidade |
| --- | --- | --- | --- | --- |
| Sem raça | 20/10/6 · 40/20/12 | como em [VILAS.md](VILAS.md) | | |
| Raffitz ("Escavação" / "Bando") | 30/10/9 · 60/20/18 | 6 · 10 | 15 s · 19 s | |
| Tengui ("Santuário" / "Discípulos") | nada, só a aura | 2 · 4 | 30 s · 35 s | 50% mais vida e 25% mais dano que a unidade comum (não soma com o bônus da raça) |
| Puggnas ("Tributo" / "Vassalos") | 35/10/6 · 70/20/12 | 4 · 8 | 20 s · 25 s | visão 1,5× |

Raffitz e Tengui recebem soldados perto de casa; Puggnas, soldados e arqueiros. No meio, todos recebem os dois.

## Santuário (Tengui)

Com pelo menos um santuário, a base e cada santuário emitem um círculo. O raio é 15, 20, 25 ou 30 casas com 1, 2, 3 ou 4 santuários.
A cada 10 s as próprias unidades dentro de um círculo recuperam 25% da vida máxima, uma vez só mesmo onde os círculos se cruzam. Perdeu a vila, a área encolhe na hora.

## Melhorias de vila

Para quem tem raça, em vila colonizada ou aliada. Cada uma custa 500 de ouro, cobrados na hora; a obra começa 10 s depois. Uma de cada vez, em ordem fixa:

1. **Torre** (10 s de obra, 100 de vida): dá visão e atira sozinha (alcance 6, dano 4 a cada 3 s). Não aceita arqueiro.
2. **Quartel** (12 s, 80 de vida): em vila colonizada, treina e dá 6 vagas; em vila aliada, aumenta a tropa da vila em 3 (próxima) ou 4 (central).
3. **Mina** (10 s, 80 de vida): 20 de ouro a cada 10 s, inclusive em vila aliada e em santuário.

- Cada construção pode ser destruída. A destruída precisa ser paga de novo antes de avançar.
- Quando a vila cai, as construções passam para o novo dono e funcionam depois que ele escolhe aliar ou colonizar.
- Obra em andamento não é cancelada nem reembolsada: termina para quem tiver a vila.
- O tempo entre o pagamento e a obra ainda não tem caravana nem construtores desenhados.

## Unidades únicas

Treinadas no quartel só pela raça dona; ocupam uma vaga; 8 s de treino; movimento 5 (como as demais tropas) e visão 6.

- **Emboscador (Raffitz):** 180 de ouro, vida 12, dano 5, alcance 1, um golpe a cada 3 s. Parado por 3 s, fica escondido: o inimigo só o vê a até 3 casas, mesmo em área revelada ou sob visão de torre. O primeiro golpe escondido dá dano dobrado.
  Enquanto há inimigo ao alcance do golpe ele não consegue se esconder de novo (sem isso, todo golpe sairia dobrado, porque o intervalo entre golpes é igual ao tempo para se esconder). Começa na postura *Manter*.
- **Hipnotizador (Tengui):** 400 de ouro, vida 10, não ataca. Com ele selecionado, clique com o botão direito num inimigo a até 2 casas. Leva 2 s e o controle é permanente, mesmo que o Hipnotizador morra. Recarrega em 30 s; se falhar (alvo saiu do alcance, ele se moveu ou faltou vaga), em 5 s. Com o alvo fora do alcance, ele anda até lá e começa a hipnose ao chegar; outra ordem cancela a caminhada, e ela também é abandonada se o alvo sair de vista, trocar de lado ou faltar vaga, sem gastar a recarga. Não vale contra Hipnotizador nem Estrategista. Alvo que ocupa vaga exige uma vaga livre sua; tropa de vila continua sem ocupar vaga. O bônus de vida Tengui não se aplica a ele.
- **Estrategista (Puggnas):** 300 de ouro, vida 12, não ataca. Suas unidades a até 5 casas atacam 20% mais rápido. Não acumula.

As unidades únicas têm visual próprio, pintado por código sobre a arte do pacote (veja [DIRECAO_DE_ARTE.md](DIRECAO_DE_ARTE.md)); sem o pacote, valem marcadores desenhados. Nenhum PNG ou ZIP novo entra no repositório.

## Pendências

- A IA não tem raça e não usa melhorias nem unidades únicas. Ao tomar uma vila melhorada, ela recebe as construções.
- A IA ainda tem coordenadas fixas e as bases agora são sorteadas (veja [CONTRATO_MAPA.md](CONTRATO_MAPA.md)). Enquanto ela não for ajustada, grave as partidas de treino com `?mapa=fixo`.
