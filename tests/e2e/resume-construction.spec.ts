import { expect, test, type Page } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

async function screenCell(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const root = page.locator('#game');
  const canvas = root.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  await expect(root).toHaveAttribute('data-zoom', /\d/);
  await expect(root).toHaveAttribute('data-camera-x', /-?\d/);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas is not visible');
  const zoom = Number(await root.getAttribute('data-zoom'));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(root).toHaveAttribute('data-pointer-world', /,/);
  const pointerWorld = (await root.getAttribute('data-pointer-world'))!.split(',').map(Number);
  const backingSize = await canvas.evaluate((element) => ({ width: (element as HTMLCanvasElement).width, height: (element as HTMLCanvasElement).height }));
  const point = {
    x: box.x + box.width / 2 + ((x + 0.5) * 12 - pointerWorld[0]) * zoom * box.width / backingSize.width,
    y: box.y + box.height / 2 + ((y + 0.5) * 12 - pointerWorld[1]) * zoom * box.height / backingSize.height,
  };
  await page.mouse.move(point.x, point.y);
  await expect(root).toHaveAttribute('data-pointer-world', /,/);
  const actual = (await root.getAttribute('data-pointer-world'))!.split(',').map(Number);
  expect(Math.floor(actual[0] / 12)).toBe(x);
  expect(Math.floor(actual[1] / 12)).toBe(y);
  return point;
}

test('right-click on an unfinished building takes the work up again', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => {
    const sim = (window as Window & { __simulation?: Simulation }).__simulation!;
    sim.entities.spawnUnit('blue', 'builder', 26, 99);
    sim.entities.createBuilding('blue', 'house', 29, 98, true);
    sim.fog.update();
  });
  const builder = await screenCell(page, 26, 99);
  await page.mouse.click(builder.x, builder.y);
  await expect(page.locator('#selection-count')).toHaveText('Construtor');
  const site = await screenCell(page, 29, 98);
  await page.mouse.click(site.x, site.y, { button: 'right' });
  await expect(page.locator('#command-feedback')).toContainText('Obra retomada');
  await expect.poll(() => page.evaluate(() => {
    const sim = (window as Window & { __simulation?: Simulation }).__simulation!;
    sim.advance(1_000);
    return sim.entities.all().find((e) => e.category === 'building' && e.team === 'blue' && e.kind === 'house' && e.x === 29 && 'underConstruction' in e && !e.underConstruction) !== undefined;
  }), { timeout: 60_000 }).toBe(true);
});
