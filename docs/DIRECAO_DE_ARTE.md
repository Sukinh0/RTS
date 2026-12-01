# Direção de arte — frente de arte

Branch `feat/arte`, a partir de `feat/ia-treino`. Escopo: aparência, legibilidade, menus e interface.
Regras de jogo, IA, treino, geração de mapa e balanceamento pertencem a outras frentes.

## Base visual

- Pacote: **Tiny Swords (Free Pack), de Pixel Frog**. Crédito exibido na ajuda e na tela de resultado.
- Pixel art sem filtro bilinear. Escalas e âncoras em `src/presentation/VisualRegistry.ts`.
- HUD e menus: madeira e pergaminho (`--ink`, `--parchment`, `--timber` em `src/style.css`;
  recortes em `src/presentation/hudArt.ts`). Tela nova usa a mesma base.
- Tudo precisa continuar legível **sem o pacote instalado** (cores e iniciais de reserva).

## Licença

- O ZIP e os PNGs, originais ou alterados, **não entram no repositório**, que é público.
  Variações são geradas por script na máquina de quem compila, como em `scripts/recolor-builder.py`.
- [ASSET_INTEGRATION.md](ASSET_INTEGRATION.md) registra: uso pessoal e comercial e modificação
  permitidos, crédito opcional; redistribuir, revender ou reempacotar os arquivos é proibido.
- [TINY_SWORDS_AUTO_DEPLOY.md](TINY_SWORDS_AUTO_DEPLOY.md) pede confirmação com o autor antes de
  publicar uma versão web aberta com os PNGs.

## Raças

Mecânicas em [RACAS.md](RACAS.md). As cores abaixo são uma **proposta** e evitam as cores de time
(amarelo e vermelho). A cor da raça identifica menus e marcadores, nunca o time.

| Raça | Papel | Cor | Direção para as variações de arte (proposta) |
| --- | --- | --- | --- |
| Raffitz | Economia | `#9a501f` cobre | ferramentas, escavação, capuz no Emboscador |
| Tengui | Elite | `#644488` violeta | santuário próprio, aura, manto no Hipnotizador |
| Puggnas | Território | `#44693a` verde | estandartes, torres de vigia, chapéu no Estrategista |

O compêndio de lore das raças não está no repositório; a aparência definitiva depende dele.

## Lacunas, em ordem sugerida

1. **Tela de escolha de raça** — refeita nesta branch.
2. **Unidades únicas:** reaproveitam folhas de outras unidades, com marcadores desenhados por código.
   Gerar variações por script, com silhueta e detalhes próprios.
3. **Vilas:** são uma casa ampliada (cinza se neutra). Falta compor vila, santuário e estado
   (neutra, colonizada, aliada).
4. **Mina de vila:** casa tingida de amarelo. **Barricada:** composta de um tronco.
5. **Obras de melhoria:** o intervalo entre pagamento e obra não tem desenho.
6. **Menu inicial:** não existe (a partida abre direto na escolha de raça).
7. **Interface em telas estreitas** e tela de resultado no mesmo padrão do HUD.

## Convivência com outras frentes

`MapScene.ts`, `style.css` e `index.html` são compartilhados. Fazer entregas pequenas e atualizar a
branch a partir de `feat/ia-treino` antes de cada PR.
