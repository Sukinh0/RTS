import { expect, test } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

test('destroying the enemy base shows victory and restart begins a fresh match', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => {
    const simulation = (window as Window & { __simulation?: Simulation }).__simulation!;
    const combatant = simulation.entities.spawnUnit('blue', 'soldier', 170, 100);
    const victim = simulation.entities.spawnUnit('red', 'soldier', 171, 100);
    victim.hp = combatant.damage;
    simulation.fog.update();
    simulation.issueCommand({ type: 'attack', team: 'blue', unitId: combatant.id, targetId: victim.id });
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 174, 100);
    const base = simulation.entities.get('red-base')!;
    base.hp = 5;
    simulation.fog.update();
    simulation.issueCommand({ type: 'attack', team: 'blue', unitId: soldier.id, targetId: base.id });
  });
  await expect(page.locator('#result-title')).toHaveText('Vitória!', { timeout: 30_000 });
  await expect(page.locator('#result-duration')).toHaveText(/^\d+:\d{2}$/);
  await expect(page.locator('.result-side.is-winner')).toHaveAttribute('data-team', 'blue');
  await expect(page.locator('.result-duel')).toHaveCount(5);
  await expect(page.locator('.result-side.is-fallen')).toHaveAttribute('data-team', 'red');
  await expect(page.locator('[data-duel="kills"]')).toHaveAttribute('aria-label', 'Tropas abatidas: você 1, inimigo 0');
  // The full numbers stay tucked away until the player asks for them.
  await expect(page.locator('#result-stats')).toBeHidden();
  await page.getByText('Ver todos os números').click();
  await expect(page.locator('#result-stats')).toBeVisible();
  await expect(page.locator('#result-stats')).toContainText('Ouro coletado');
  await expect(page.locator('#result-stats')).toContainText('Madeira gasta');
  await expect(page.locator('#result-stats')).toContainText('Pedra coletada');
  await expect(page.locator('#result-stats tbody tr').filter({ hasText: 'Tropas abatidas' }).locator('td').first()).toHaveText('1');
  await page.locator('#restart-game').click();
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#game-result')).toBeHidden();
  const hasBothBases = await page.evaluate(() => {
    const simulation = (window as Window & { __simulation?: Simulation }).__simulation!;
    return Boolean(simulation.entities.get('blue-base') && simulation.entities.get('red-base'));
  });
  expect(hasBothBases).toBe(true);
});

test('destroying the blue base shows defeat', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => {
    const simulation = (window as Window & { __simulation?: Simulation }).__simulation!;
    const soldier = simulation.entities.spawnUnit('red', 'soldier', 25, 100);
    const base = simulation.entities.get('blue-base')!;
    base.hp = 5;
    simulation.fog.update();
    simulation.issueCommand({ type: 'attack', team: 'red', unitId: soldier.id, targetId: base.id });
  });
  await expect(page.locator('#result-title')).toHaveText('Derrota', { timeout: 30_000 });
});

test('complete result report fits a compact screen and remains scrollable', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 700 });
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => {
    const simulation = (window as Window & { __simulation?: Simulation }).__simulation!;
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 174, 100);
    const base = simulation.entities.get('red-base')!;
    base.hp = soldier.damage;
    simulation.fog.update();
    simulation.issueCommand({ type: 'attack', team: 'blue', unitId: soldier.id, targetId: base.id });
  });
  await expect(page.locator('#result-stats tbody tr')).toHaveCount(14);
  const card = await page.locator('.result-card').boundingBox();
  expect(card).not.toBeNull();
  expect(card!.x).toBeGreaterThanOrEqual(0);
  expect(card!.x + card!.width).toBeLessThanOrEqual(480);
  expect(card!.y + card!.height).toBeLessThanOrEqual(700);
  await page.locator('#restart-game').scrollIntoViewIfNeeded();
  await expect(page.locator('#restart-game')).toBeVisible();
});
