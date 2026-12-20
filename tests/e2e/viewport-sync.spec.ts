import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 667, height: 343 }, hasTouch: true, isMobile: true });

test('the canvas follows the screen size after it changes in steps', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  const size = () => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#game canvas')!;
    return [canvas.width, canvas.height];
  });
  for (const [w, h] of [[740, 360], [667, 343], [844, 390]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect.poll(size).toEqual([w, h]);
  }
  // The page itself does not scroll on a phone.
  expect(await page.evaluate(() => getComputedStyle(document.body).position)).toBe('fixed');
});
