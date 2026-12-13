import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 667, height: 343 }, hasTouch: true, isMobile: true });

test('on a phone, tapping a race selects it and the confirm button starts the match', async ({ page }) => {
  await page.goto('/?escolher');
  // The title screen comes first.
  await page.locator('#btn-menu-play').tap();
  const confirm = page.locator('#btn-race-confirm');
  await expect(confirm).toBeDisabled();
  await page.locator('#btn-race-tengui').tap();
  await expect(page.locator('#btn-race-tengui')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#race-picker .race-detail')).toContainText('Hipnotizador');
  await page.locator('#btn-race-puggnas').tap();
  await expect(confirm).toHaveText('Jogar como Puggnas');
  await expect(confirm).toBeInViewport();
  await confirm.tap();
  await expect(page.locator('#race-picker')).toHaveCount(0);
});
