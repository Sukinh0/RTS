import { expect, test } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

test('the red side starts at its own base, orders its own units and leaves blue to the AI', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?lado=vermelho&sandbox&seed=4242');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#team-status')).toContainText('Vermelho ·');
  await page.locator('#sb-spawn-soldier').click();
  await expect(page.locator('#command-feedback')).toContainText('Soldado vermelho gerado');
  const controlled = await page.evaluate(() => {
    const sim = (window as Window & { __simulation?: Simulation }).__simulation!;
    return [...sim.aiControllers.keys()];
  });
  expect(controlled).toEqual(['blue']);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'test-results/red-side.png' });
  expect(errors).toEqual([]);
});
