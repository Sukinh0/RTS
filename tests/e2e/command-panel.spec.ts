import { expect, test, type Page } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

type Hook = Window & { __simulation?: Simulation };

async function screenCell(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const root = page.locator('#game');
  const canvas = root.locator('canvas');
  const box = (await canvas.boundingBox())!;
  const zoom = Number(await root.getAttribute('data-zoom'));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(root).toHaveAttribute('data-pointer-world', /,/);
  const world = (await root.getAttribute('data-pointer-world'))!.split(',').map(Number);
  const backing = await canvas.evaluate((element) => ({ width: (element as HTMLCanvasElement).width, height: (element as HTMLCanvasElement).height }));
  return {
    x: box.x + box.width / 2 + ((x + 0.5) * 12 - world[0]) * zoom * box.width / backing.width,
    y: box.y + box.height / 2 + ((y + 0.5) * 12 - world[1]) * zoom * box.height / backing.height,
  };
}

const clipped = (page: Page) => page.locator('#action-bar').evaluate((bar) => {
  const area = bar.getBoundingClientRect();
  return Array.from(bar.querySelectorAll('button')).some((button) => {
    const box = button.getBoundingClientRect();
    return box.bottom > area.bottom + 1 || box.right > area.right + 1;
  });
});

for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`pelotão cheio cabe no painel sem rolar (${size.width}x${size.height})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?noai=1&raca=raffitz&dicas=0');
    await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
    const first = await page.evaluate(() => {
      const simulation = (window as Hook).__simulation!;
      const [bx, by] = simulation.map.definition.teamStarts.blue.base;
      let first: { x: number; y: number } | null = null;
      for (let index = 0; index < 12; index += 1) {
        const kind = index % 3 === 0 ? 'soldier' : index % 3 === 1 ? 'archer' : 'shieldbearer';
        for (let dy = 3; dy < 14; dy += 1) {
          let placed = false;
          for (let dx = -6; dx < 20 && !placed; dx += 1) {
            try {
              const unit = simulation.entities.spawnUnit('blue', kind, bx + dx, by + dy);
              simulation.platoons.onProduced(unit);
              first ??= { x: unit.x, y: unit.y };
              placed = true;
            } catch { /* occupied cell */ }
          }
          if (placed) break;
        }
      }
      return first!;
    });
    const point = await screenCell(page, first.x, first.y);
    await page.mouse.click(point.x, point.y);
    await expect(page.locator('#selection-count')).toHaveText('12 unidades');
    await expect(page.locator('.platoon-member')).toHaveCount(12);
    await expect(page.locator('#btn-platoon-retreat')).toBeVisible();
    await expect(page.locator('#btn-formation-line')).toBeVisible();
    expect(await clipped(page)).toBe(false);
    const bar = await page.locator('#action-bar').evaluate((element) => element.scrollHeight - element.clientHeight);
    expect(bar).toBeLessThanOrEqual(1);
  });
}

test('operário não constrói: só a base tem os botões de construir', async ({ page }) => {
  await page.goto('/?noai=1&raca=raffitz&dicas=0');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  const worker = await page.evaluate(() => {
    const { x, y } = (window as Hook).__simulation!.entities.get('blue-worker-1')!;
    return { x, y };
  });
  const point = await screenCell(page, worker.x, worker.y);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('#selection-count')).toHaveText('Operário');
  await expect(page.locator('[id^="btn-build-"]')).toHaveCount(0);
  await expect(page.locator('#action-bar')).toContainText('clique na base');
});
