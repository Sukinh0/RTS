import { expect, test, type Page } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

type GameWindow = Window & { __simulation?: Simulation };

const soldier = (page: Page) => page.evaluate(() => {
  const unit = (window as GameWindow).__simulation!.entities.get('blue-soldier-1');
  return unit?.category === 'unit' ? { stance: unit.stance, x: unit.x, y: unit.y } : null;
});
const enemyHp = (page: Page) => page.evaluate(() =>
  (window as GameWindow).__simulation!.entities.get('red-soldier-1')?.hp ?? 0);

test('combat stances: buttons and keys change the stance, and units react to it', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => {
    const sim = (window as GameWindow).__simulation!;
    sim.entities.spawnUnit('blue', 'soldier', 28, 99);
    sim.fog.update();
  });

  const canvas = page.locator('#game canvas');
  const box = (await canvas.boundingBox())!;
  const root = page.locator('#game');
  const zoom = Number(await root.getAttribute('data-zoom'));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(root).toHaveAttribute('data-pointer-world', /,/);
  const center = (await root.getAttribute('data-pointer-world'))!.split(',').map(Number);
  const size = await canvas.evaluate((el) => ({ w: (el as HTMLCanvasElement).width, h: (el as HTMLCanvasElement).height }));
  await page.mouse.click(
    box.x + box.width / 2 + (28.5 * 12 - center[0]) * zoom * box.width / size.w,
    box.y + box.height / 2 + (99.5 * 12 - center[1]) * zoom * box.height / size.h,
  );
  await expect(root).toHaveAttribute('data-selected-ids', 'blue-soldier-1');

  const pressed = (stance: string) => expect(page.locator(`#btn-stance-${stance}`)).toHaveAttribute('aria-pressed', 'true');
  await pressed('alert');
  await page.locator('#btn-stance-hold').click();
  await pressed('hold');
  expect((await soldier(page))?.stance).toBe('hold');
  await page.keyboard.press('c');
  await pressed('passive');
  await page.keyboard.press('x');
  await pressed('hold');
  await expect(page.locator('#selection-details')).toContainText('Manter');

  // Holding: an enemy in sight but out of range is left alone.
  await page.evaluate(() => {
    const sim = (window as GameWindow).__simulation!;
    const enemy = sim.entities.spawnUnit('red', 'soldier', 32, 99);
    enemy.stance = 'passive';
    sim.fog.update();
    sim.advance(1_000);
  });
  expect(await soldier(page)).toEqual({ stance: 'hold', x: 28, y: 99 });
  expect(await enemyHp(page)).toBe(18);

  // Alert: with no other order, the soldier goes to it and strikes.
  await page.keyboard.press('z');
  await pressed('alert');
  await expect.poll(() => enemyHp(page), { timeout: 15_000 }).toBeLessThan(18);
  expect((await soldier(page))!.x).toBeGreaterThan(28);
});

test('combat marks: a taunted unit is flagged while the shieldbearer holds it', async ({ page }) => {
  await page.goto('/?noai=1');
  const root = page.locator('#game');
  await expect(root).toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => {
    const sim = (window as GameWindow).__simulation!;
    sim.entities.spawnUnit('blue', 'soldier', 28, 99).stance = 'hold';
    sim.entities.spawnUnit('red', 'shieldbearer', 30, 99).stance = 'hold';
    sim.fog.update();
  });
  await expect(root).toHaveAttribute('data-taunted-ids', 'blue-soldier-1');
  await page.evaluate(() => {
    const sim = (window as GameWindow).__simulation!;
    sim.entities.remove('red-shieldbearer-1');
    sim.fog.update();
  });
  await expect(root).toHaveAttribute('data-taunted-ids', '');
});
