# Economia — V1

## Recursos
A V1 possui dois recursos:
- Moedas
- Madeira

## Renda dos operários
Operários **não geram ouro parados**. Para eles, a única fonte é a mina.

## Mina
- Um operário pode receber ordem para trabalhar em uma mina.
- Após 30 segundos completos: +80 moedas.
- Se morrer, sair ou for interrompido antes do ciclo terminar: +0.
- Até 4 operários simultâneos por mina, cada um com timer próprio.
- As vilas têm renda própria (ver `VILAS.md`).

## Madeira
Fluxo da V1:
1. Operário recebe ordem em floresta.
2. Vai até célula válida de coleta.
3. Coleta até sua capacidade.
4. Retorna à base.
5. Deposita madeira.
6. Se a ordem continuar válida, retorna à floresta.

Defaults iniciais:
- capacidade: 20 madeira
- taxa: 2 madeira/s

## Construções
### Casa
- 150 moedas
- 100 madeira
- produz operários

### Quartel
- 200 moedas
- 120 madeira
- produz soldados, escudeiros, batedores e arqueiros

## Estado inicial
- 100 moedas
- 50 madeira
- 2 operários

Consequência de design: nenhuma construção adicional pode ser feita imediatamente; o jogador precisa desenvolver a economia.
