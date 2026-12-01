import { expect, test } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

test('a village won in battle asks for a final choice, and allying hands over troops', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  // A strong group stands next to the neutral village on the blue side.
  await page.evaluate(() => {
    const sim = (window as Window & { __simulation?: Simulation }).__simulation!;
    const village = sim.entities.get('village-blue')!;
    let placed = 0;
    for (let ring = 2; ring < 6 && placed < 8; ring += 1) {
      for (let dy = -ring; dy <= 4 + ring && placed < 8; dy += 1) {
        const x = village.x - ring;
        const y = village.y + dy;
        if (!sim.entities.isFreeForUnit(x, y, '')) continue;
        const unit = sim.entities.spawnUnit('blue', 'soldier', x, y);
        unit.hp = unit.maxHp = 300;
        unit.damage = 30;
        placed += 1;
      }
    }
    sim.fog.update();
  });
  await expect(page.locator('#command-feedback')).toContainText('Vila conquistada', { timeout: 60_000 });
  await expect(page.locator('#btn-village-ally')).toBeVisible();
  await expect(page.locator('#btn-village-colonize')).toBeVisible();
  await page.screenshot({ path: 'test-results/village-choice.png' });
  await page.locator('#btn-village-ally').click();
  await expect(page.locator('#command-feedback')).toContainText('Vila aliada');
  await expect.poll(() => page.evaluate(() => {
    const sim = (window as Window & { __simulation?: Simulation }).__simulation!;
    return sim.villages.stateOf('village-blue')!.levy.size;
  }), { timeout: 60_000 }).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
