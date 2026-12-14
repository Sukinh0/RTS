import { expect, test } from '@playwright/test';

test('the flags switch the menu between Portuguese and English and the choice stays', async ({ page }) => {
  await page.goto('/?escolher');
  await expect(page.locator('#btn-menu-play')).toHaveText('Jogar');
  await page.locator('#btn-lang-en').click();
  await expect(page.locator('#btn-menu-play')).toHaveText('Play');
  await expect(page.locator('#help-title')).toHaveText('Field commands');
  await page.goto('/?escolher');
  await expect(page.locator('#btn-menu-play')).toHaveText('Play');
  await page.locator('#btn-lang-pt').click();
  await expect(page.locator('#btn-menu-play')).toHaveText('Jogar');
});
