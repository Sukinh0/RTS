# Relatório de números por raça

Feito em 01/12/2026, com `config/balance.v1.json` e `config/races.v1.json` já com o ouro vindo só da mineração (#21).

São **contas sobre a configuração**, não partidas. Não consideram caminhada, posição, mira nem as escolhas do jogador. Servem para decidir o que observar nos testes. Nenhum valor do jogo foi alterado.

## 1. Referência: o operário na mina

| | Ouro por minuto por operário | Mina cheia (4) | Operário (150 de ouro) se paga em |
|---|---:|---:|---:|
| Demais | 160 | 640 | 56 s |
| Raffitz | 200 | 800 | 45 s |

O operário também precisa de vaga civil. Há 10 minas por partida.

## 2. Vila colonizada, por minuto (ouro / madeira / pedra)

| Raça | Vila próxima | Ouro em operários mineradores | Vila central | Ouro em operários mineradores |
|---|---|---:|---|---:|
| Sem raça | 120 / 60 / 36 | 0,75 | 240 / 120 / 72 | 1,50 |
| Raffitz | 180 / 60 / 54 | 0,90 (do próprio Raffitz) | 360 / 120 / 108 | 1,80 |
| Puggnas | 210 / 60 / 36 | 1,31 | 420 / 120 / 72 | 2,63 |
| Tengui | nada (santuário) | 0 | nada | 0 |

**Leitura:** em ouro, uma vila próxima vale cerca de um operário. O que a vila tem a mais é não precisar de vaga civil e entregar madeira e pedra sem operário. A central do Puggnas é a maior renda de vila do jogo.

## 3. Vila aliada: o grupo completo

"Custo em quartel" é quanto custaria treinar a mesma quantidade pelo preço base. Dano por segundo considera todos atacando.

| Vila | Raça | Tropas | Vida somada | Dano/s | Custo em quartel | Reposição por tropa |
|---|---|---:|---:|---:|---:|---:|
| Próxima | Sem raça | 4 | 72 | 6,7 | 400 | 20 s |
| Próxima | Raffitz | 6 | 108 | 10,0 | 600 | 15 s |
| Próxima | Tengui | 2 | 54 | 4,0 | 200 | 30 s |
| Próxima | Puggnas | 4 | 56 | 7,3 | 560 | 20 s |
| Central | Sem raça | 8 | 112 | 14,7 | 1120 | 25 s |
| Central | Raffitz | 10 | 140 | 18,3 | 1400 | 19 s |
| Central | Tengui | 4 | 84 | 9,0 | 560 | 35 s |
| Central | Puggnas | 8 | 112 | 14,7 | 1120 | 25 s |

**Pontos de atenção:**
- A aliança Tengui é a mais fraca em número, vida, dano e reposição. Cada discípulo é melhor, mas o grupo não compensa.
- O arredondamento reduz o bônus do soldado discípulo: o dano vai de 5 para 6 (+20%, e não +25%). O arqueiro vai de 8 para 10 (+25%).
- Na vila próxima, os Puggnas têm menos vida que o grupo sem raça (56 contra 72), porque recebem arqueiros. A vantagem deles é a visão.

## 4. Melhorias da vila

A ordem é fixa: torre, quartel e mina. Cada uma custa 500.

| Compra | O que entrega | Comparação |
|---|---|---|
| Torre | 100 de vida, dano 4 a cada 3 s, alcance 6, sem arqueiro | A torre comum custa 200 de ouro, 150 de madeira e 100 de pedra, e precisa de um arqueiro |
| Quartel (colonizada) | +6 vagas e treino | O quartel comum dá as mesmas 6 vagas por 200 de ouro e 120 de madeira (Puggnas: 150 e 90) |
| Quartel (aliada) | +3 ou +4 tropas da vila | Não há equivalente |
| Mina | +120 de ouro por minuto | Sozinha, paga 500 em 4 min 10 s |

**Principal achado:** para ter a mina é preciso comprar as três, 1500 de ouro. Contando só o ouro da mina, o retorno leva **12 min 30 s** depois de pronta. Com 1500 de ouro daria para treinar 10 operários (800 a 1600 de ouro por minuto, se houver casas e vagas nas minas). Hoje a mina da vila só se justifica se a torre e o quartel também forem úteis, ou quando faltar vaga civil.

Opções para decidir depois dos testes: baratear as melhorias, aumentar a renda da mina ou deixar escolher a ordem. **Nada foi alterado.**

## 5. Tengui: tropas próprias

Vida e custo sobem 20%. Vida por ouro fica praticamente igual (0% a +4%, por arredondamento). Dano por ouro cai 16,7% para quem ataca (soldado e arqueiro).

A vantagem fica em ter mais vida **por vaga** e na cura dos santuários (25% da vida a cada 10 s). Ou seja, o bônus pesa quando o limite é a vaga, e atrapalha quando o limite é o ouro. Somado à falta de renda de vila, os Tengui são a raça com mais risco de ficar para trás na economia.

## 6. Unidades únicas

- **Emboscador (180, vida 12, dano 5, alcance 1):** custa 80 a mais que o soldado (100, vida 18, alcance 2), com o mesmo dano. Todo o valor está em se esconder e no primeiro golpe em dobro (10). Se for descoberto cedo, perde a troca.
- **Estrategista (300, aura de +20% de ataque):** pelo ouro, equivale a 3 soldados; em dano, empata com eles quando há 15 soldados na aura. Pela vaga, empata a partir de 5 soldados. Vale com exército grande ou com poucas vagas.
- **Hipnotizador (400):** cada hipnose tira uma tropa do inimigo e dá uma a você. Com soldados, são 200 de ouro de diferença por uso, e duas hipnoses cobrem o custo. Ele se paga rápido se sobreviver, e a recarga é de 30 s. É a unidade com maior potencial de desequilíbrio.

## 7. O que observar nos testes

1. A mina da vila é comprada alguma vez?
2. Os Tengui conseguem acompanhar a economia sem renda de vila?
3. A aliança Tengui é escolhida alguma vez?
4. A renda da vila central Puggnas decide a partida?
5. O Emboscador sobrevive o suficiente para usar o esconderijo?
6. Com que frequência o Hipnotizador consegue um segundo uso?
7. Sem ganho passivo, o começo da partida ficou lento demais com alguma raça?
