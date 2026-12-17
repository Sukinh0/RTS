import { expect, test } from '@playwright/test';

test('after Play the tutorial is offered, can be walked through, and leads to the race choice', async ({ page }) => {
  await page.goto('/?escolher&tutorial=1');
  await page.locator('#btn-menu-play').click();
  await expect(page.locator('#tutorial h1')).toHaveText('Você deseja um breve tutorial?');
  await expect(page.locator('#race-picker')).toHaveCount(0);

  await page.locator('#btn-tutorial-yes').click();
  await expect(page.locator('#tutorial-step-title')).toHaveText('O objetivo');
  let guard = 0;
  while (await page.locator('#btn-tutorial-next').textContent() === 'Próximo' && guard < 10) {
    await page.locator('#btn-tutorial-next').click();
    guard += 1;
  }
  await expect(page.locator('#btn-tutorial-next')).toHaveText('Entendi, escolher a raça');
  await page.locator('#btn-tutorial-next').click();
  await expect(page.locator('#tutorial')).toHaveCount(0);
  await expect(page.locator('#race-picker')).toBeVisible();
});

test('"No, I already know" goes straight to the race choice, and "do not show again" is kept', async ({ page }) => {
  await page.goto('/?escolher&tutorial=1');
  await page.locator('#btn-menu-play').click();
  await page.locator('#tutorial-skip').check();
  await page.locator('#btn-tutorial-no').click();
  await expect(page.locator('#race-picker')).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem('rts-tutorial-skip'))).toBe('1');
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
