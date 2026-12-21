import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 667, height: 343 }, hasTouch: true, isMobile: true });
test.setTimeout(90_000);

test('after the system cancels touches, one finger still pans the map', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  const client = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: { x: number; y: number; id: number }[] = []) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const origin = () => page.locator('#minimap').getAttribute('data-camera-origin');
  // Two fingers go down and the system takes them away: no lift events reach the page.
  await send('touchStart', [{ x: 200, y: 150, id: 1 }, { x: 260, y: 190, id: 2 }]);
  await page.waitForTimeout(150);
  await send('touchCancel');
  await page.waitForTimeout(500);
  const before = await origin();
  await send('touchStart', [{ x: 300, y: 170, id: 1 }]);
  for (let i = 1; i <= 6; i += 1) await send('touchMove', [{ x: 300 + i * 25, y: 170 + i * 10, id: 1 }]);
  await send('touchEnd');
  // Without the recovery the leftover finger makes this a pinch and the map does not move.
  await expect.poll(origin).not.toBe(before);
});
