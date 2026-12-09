import { expect, test } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

type Hook = Window & { __simulation?: Simulation };
const ticks = (page: import('@playwright/test').Page) => page.evaluate(() => (window as Hook).__simulation?.clock.ticks ?? -1);

test('Esc pausa e continua a partida', async ({ page }) => {
  await page.goto('/?noai=1&raca=tengui');
  await page.waitForSelector('#game[data-ready="true"]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  if (!(await page.locator('#pause-menu').count())) await page.keyboard.press('Escape');
  await expect(page.locator('#pause-menu')).toBeVisible();
  const t1 = await ticks(page);
  await page.waitForTimeout(600);
  const t2 = await ticks(page);
  expect(t2).toBe(t1);
  await page.click('#pause-resume');
  await expect(page.locator('#pause-menu')).toHaveCount(0);
  await page.waitForTimeout(600);
  expect(await ticks(page)).toBeGreaterThan(t2);
});

test('botão de pausa abre o menu e Esc fecha', async ({ page }) => {
  await page.goto('/?noai=1&raca=tengui');
  await page.waitForSelector('#game[data-ready="true"]');
  await page.click('#btn-pause');
  await expect(page.locator('#pause-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-menu')).toHaveCount(0);
});

test('botão de pausa é visível e primeiros passos minimiza', async ({ page }) => {
  await page.goto('/?noai=1&raca=tengui&dicas=1');
  await page.waitForSelector('#game[data-ready="true"]');
  const box = await page.locator('#btn-pause').boundingBox();
  expect(box?.width).toBeGreaterThan(20);
  await page.click('.first-steps-min');
  await expect(page.locator('#first-steps')).toHaveClass(/is-minimized/);
  await expect(page.locator('#first-steps .first-steps-list')).toBeHidden();
  await page.click('.first-steps-min');
  await expect(page.locator('#first-steps .first-steps-list')).toBeVisible();
});
