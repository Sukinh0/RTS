import { expect, test, type Page } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';
import type { BuildingEntity } from '../../src/core/entities/EntityStore';

async function screenCell(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const root = page.locator('#game');
  const canvas = root.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  await expect(root).toHaveAttribute('data-zoom', /\d/);
  await expect(root).toHaveAttribute('data-camera-x', /-?\d/);
  const box = (await canvas.boundingBox())!;
  const zoom = Number(await root.getAttribute('data-zoom'));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(root).toHaveAttribute('data-pointer-world', /,/);
  const pointer = (await root.getAttribute('data-pointer-world'))!.split(',').map(Number);
  const backing = await canvas.evaluate((element) => ({ width: (element as HTMLCanvasElement).width, height: (element as HTMLCanvasElement).height }));
  return {
    x: box.x + box.width / 2 + ((x + 0.5) * 12 - pointer[0]) * zoom * box.width / backing.width,
    y: box.y + box.height / 2 + ((y + 0.5) * 12 - pointer[1]) * zoom * box.height / backing.height,
  };
}

const garrisonOf = (page: Page) => page.evaluate(() => {
  const sim = (window as Window & { __simulation?: Simulation }).__simulation!;
  const tower = sim.entities.all().find((e): e is BuildingEntity => e.category === 'building' && e.team === 'blue' && e.kind === 'tower');
  return tower?.garrison?.id ?? null;
});

test('an archer enters the tower with a right-click and leaves with its button', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => {
    const sim = (window as Window & { __simulation?: Simulation }).__simulation!;
    sim.entities.spawnUnit('blue', 'archer', 27, 99);
    sim.entities.createBuilding('blue', 'tower', 30, 98);
    sim.fog.update();
  });
  const archer = await screenCell(page, 27, 99);
  await page.mouse.click(archer.x, archer.y);
  await expect(page.locator('#selection-count')).toHaveText('Arqueiro');
  const tower = await screenCell(page, 30, 99);
  await page.mouse.click(tower.x, tower.y, { button: 'right' });
  await expect(page.locator('#command-feedback')).toContainText('Arqueiro indo para a torre');
  await expect.poll(() => garrisonOf(page), { timeout: 30_000 }).toBe('blue-archer-1');
  const again = await screenCell(page, 30, 99);
  await page.mouse.click(again.x, again.y);
  await expect(page.locator('#selection-details')).toContainText('Arqueiro na torre');
  await testInfo.attach('manned-tower', { body: await page.screenshot(), contentType: 'image/png' });
  await page.screenshot({ path: 'test-results/tower-archer.png' });
  await page.locator('#btn-ungarrison').click();
  await expect.poll(() => garrisonOf(page)).toBeNull();
  await expect(page.locator('#command-feedback')).toContainText('Arqueiro saiu');
  expect(errors).toEqual([]);
});
