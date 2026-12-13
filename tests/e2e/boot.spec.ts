import { expect, test } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

test('HUD clock follows simulation time and stops at the result', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => {
    const simulation = (window as Window & { __simulation?: Simulation }).__simulation!;
    simulation.advance(65_000);
  });
  await expect(page.locator('#match-timer')).toHaveText('01:05');
  await page.evaluate(() => {
    const simulation = (window as Window & { __simulation?: Simulation }).__simulation!;
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 174, 100);
    const base = simulation.entities.get('red-base')!;
    base.hp = soldier.damage;
    simulation.fog.update();
    simulation.issueCommand({ type: 'attack', team: 'blue', unitId: soldier.id, targetId: base.id });
  });
  await expect(page.locator('#result-title')).toHaveText('Vitória!');
  const finalTime = await page.locator('#match-timer').textContent();
  await page.waitForTimeout(250);
  await expect(page.locator('#match-timer')).toHaveText(finalTime!);
});

test('browser loads and navigates the map', async ({ page }) => {
  await page.goto('/?seed=123');
  await expect(page).toHaveTitle('Ermalém: Terras Abandonadas');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect.poll(async () => Number(await page.locator('#game').getAttribute('data-ticks'))).toBeGreaterThan(0);
  const canvas = page.locator('#game canvas');
  const beforeZoom = Number(await page.locator('#game').getAttribute('data-zoom'));
  await canvas.hover();
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => Number(await page.locator('#game').getAttribute('data-zoom'))).toBeGreaterThan(beforeZoom);
  const beforePan = await page.locator('#game').getAttribute('data-camera-x');
  await page.keyboard.down('d');
  await expect.poll(async () => page.locator('#game').getAttribute('data-camera-x')).not.toBe(beforePan);
  await page.keyboard.up('d');
  await expect.poll(async () => {
    const status = await page.locator('#team-status').textContent();
    return Number(status?.match(/(\d+) moedas/)?.[1] ?? 0);
  }).toBe(100); // idle workers earn nothing
  const afterKeyboard = await page.locator('#game').getAttribute('data-camera-x');
  const bounds = await canvas.boundingBox();
  if (!bounds) throw new Error('Canvas is not visible');
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(bounds.x + bounds.width / 2 - 100, bounds.y + bounds.height / 2, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await expect.poll(async () => page.locator('#game').getAttribute('data-camera-x')).not.toBe(afterKeyboard);
});

test('debug mode inspects a cell', async ({ page }) => {
  await page.goto('/?debug=1&seed=123');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await page.locator('#game canvas').click({ position: { x: 480, y: 300 } });
  await expect(page.locator('#inspect')).toContainText('Célula');
  await expect(page.locator('#game')).toHaveAttribute('data-cell', /\d+,\d+/);
});
