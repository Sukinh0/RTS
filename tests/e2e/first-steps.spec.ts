import { expect, test } from '@playwright/test';

interface StatsHost { __simulation: { stats: { produced(team: string, kind: string): void; killed(team: string, kind: string): void } } }

test('first steps card guides a new player, ticks by itself and can be closed', async ({ page }) => {
  await page.goto('/?dicas=1&noai=1');
  const card = page.locator('#first-steps');
  await expect(card).toBeVisible();
  await expect(card.locator('li')).toHaveCount(5);
  await expect(card.locator('li.is-current')).toHaveAttribute('data-step', 'select');

  await page.evaluate(() => {
    const host = window as unknown as StatsHost;
    host.__simulation.stats.produced('blue', 'soldier');
  });
  await expect(card.locator('li[data-step="train"]')).toHaveClass(/is-done/);
  await expect(card.locator('li.is-current')).toHaveAttribute('data-step', 'select');

  // The card must never sit on top of the controls the player needs.
  const box = await card.boundingBox();
  const dock = await page.locator('#minimap-section').boundingBox();
  expect(box).not.toBeNull();
  expect(dock).not.toBeNull();
  expect(box!.y + box!.height).toBeLessThan(dock!.y);

  await card.getByRole('button', { name: 'Fechar primeiros passos' }).click();
  await expect(card).toHaveCount(0);
});

test('first steps card stays out of test and training pages', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.locator('#first-steps')).toHaveCount(0);
});
