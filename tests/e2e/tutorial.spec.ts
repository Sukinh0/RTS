import { expect, test, type Page } from '@playwright/test';

/** Picks the first race; on a phone the choice needs a second tap to confirm. */
async function pickRace(page: Page) {
  await page.locator('#race-picker button').first().click();
  const confirm = page.locator('#btn-race-confirm');
  if (await confirm.isVisible()) await confirm.click();
}

test('after Play the tutorial is offered and "Yes" leads to the race choice and then the practice', async ({ page }) => {
  await page.goto('/?escolher&tutorial=1');
  await page.locator('#btn-menu-play').click();
  await expect(page.locator('#tutorial h1')).toHaveText('Você deseja um breve tutorial?');
  await expect(page.locator('#race-picker')).toHaveCount(0);
  await page.locator('#btn-tutorial-yes').click();
  await expect(page.locator('#tutorial')).toHaveCount(0);
  await expect(page.locator('#race-picker')).toBeVisible();
  await pickRace(page);
  await expect(page.locator('#coach')).toBeVisible();
  await expect(page.locator('#coach')).toHaveAttribute('data-step', 'select');
  expect(await page.evaluate(() => (window as unknown as { __simulation: { aiControllers: Map<string, unknown> } }).__simulation.aiControllers.size)).toBe(0);
});

test('leaving the practice reloads the game without the practice', async ({ page }) => {
  await page.goto('/?escolher&tutorial=1');
  await page.locator('#btn-menu-play').click();
  await page.locator('#btn-tutorial-yes').click();
  await pickRace(page);
  await page.locator('#btn-coach-leave').click();
  await page.waitForURL((url) => url.search === '');
  await expect(page.locator('#coach')).toHaveCount(0);
});

test('"No, I already know" goes straight to the race choice, and "do not show again" is kept', async ({ page }) => {
  await page.goto('/?escolher&tutorial=1');
  await page.locator('#btn-menu-play').click();
  await page.locator('#tutorial-skip').check();
  await page.locator('#btn-tutorial-no').click();
  await expect(page.locator('#race-picker')).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem('rts-tutorial-skip'))).toBe('1');
  await pickRace(page);
  await expect(page.locator('#coach')).toHaveCount(0);
});

test('the menu button on the invitation returns to the title screen', async ({ page }) => {
  await page.goto('/?escolher&tutorial=1');
  await page.locator('#btn-menu-play').click();
  await page.locator('#btn-tutorial-back').click();
  await expect(page.locator('#btn-menu-play')).toBeVisible();
  await expect(page.locator('#tutorial')).toHaveCount(0);
});

test('automated runs go straight from Play to the race choice', async ({ page }) => {
  await page.goto('/?escolher');
  await page.locator('#btn-menu-play').click();
  await expect(page.locator('#race-picker')).toBeVisible();
  await expect(page.locator('#tutorial')).toHaveCount(0);
});
