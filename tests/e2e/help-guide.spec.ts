import { expect, test } from '@playwright/test';

test('help guide shows controls and troops as icons, and brings the first steps back', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#first-steps')).toHaveCount(0);
  await page.locator('#btn-help').click();
  const dialog = page.locator('#help-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.help-cards li')).toHaveCount(3);
  await expect(dialog.locator('.help-troops li')).toHaveCount(6);
  await expect(dialog.locator('.help-keys kbd').first()).toBeVisible();
  await expect(dialog.getByText('Tiny Swords')).toBeVisible();

  // Every control stays inside the screen, so nothing is cut off on a compact display.
  const box = await dialog.boundingBox();
  const view = page.viewportSize()!;
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(view.height);

  await dialog.getByRole('button', { name: 'Rever primeiros passos' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('#first-steps')).toBeVisible();
  await expect(page.locator('#first-steps li')).toHaveCount(5);
});

test('help guide closes with the button, Escape and a click outside', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  const dialog = page.locator('#help-dialog');
  await page.locator('#btn-help').click();
  await page.getByRole('button', { name: 'Fechar ajuda' }).click();
  await expect(dialog).not.toBeVisible();
  await page.locator('#btn-help').click();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await page.locator('#btn-help').click();
  await page.mouse.click(8, 300);
  await expect(dialog).not.toBeVisible();
});
