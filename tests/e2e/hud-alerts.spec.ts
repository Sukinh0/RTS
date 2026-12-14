import { expect, test } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

type Win = Window & { __simulation?: Simulation };

test('idle workers, attack alert and full population show up on the HUD and answer the keys', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');

  // The starting workers have nothing to do yet: the chip shows and "." brings one up.
  const chip = page.locator('#btn-idle-workers');
  await expect(chip).toBeVisible();
  expect(Number(await chip.locator('.chip-count').textContent())).toBeGreaterThan(0);
  await page.keyboard.press('.');
  await expect(page.locator('#selection-count')).not.toHaveText('Nenhuma seleção');

  // Space with no attack says so.
  await page.keyboard.press('Space');
  await expect(page.locator('#command-feedback')).toContainText('Nenhum ataque recente');
  await expect(page.locator('#alert-banner')).toBeHidden();

  // An enemy soldier next to one of our workers opens an alert.
  await page.evaluate(() => {
    const simulation = (window as Win).__simulation!;
    const worker = simulation.entities.all().find((entity) => entity.team === 'blue' && entity.category === 'unit' && entity.kind === 'worker')!;
    const enemy = simulation.entities.spawnUnit('red', 'soldier', worker.x + 1, worker.y);
    simulation.fog.update();
    simulation.issueCommand({ type: 'attack', team: 'red', unitId: enemy.id, targetId: worker.id });
  });
  await expect(page.locator('#alert-banner')).toBeVisible();
  await expect(page.locator('#alert-text')).toContainText('sob ataque');

  // A full civilian limit tags the population and says why.
  await page.evaluate(() => {
    const simulation = (window as Win).__simulation!;
    const cap = simulation.production.getCapacity('blue');
    for (let i = cap.civilianUnits; i < cap.civilianCapacity; i += 1) {
      simulation.entities.spawnUnit('blue', 'worker', 20 + (i % 10), 100 + Math.floor(i / 10));
    }
  });
  await expect(page.locator('.population-pill')).toHaveClass(/is-full/);
});
