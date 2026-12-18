import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 667, height: 343 }, hasTouch: true, isMobile: true });

test.setTimeout(120_000);
test('on a phone the map edges can be brought out from under the floating minimap and buttons', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  const client = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints: x === undefined ? [] : [{ x, y: y ?? 0 }],
  });
  const pan = async (fromX: number, fromY: number, toX: number, toY: number) => {
    await touch('touchStart', fromX, fromY);
    for (let i = 1; i <= 3; i += 1) await touch('touchMove', fromX + ((toX - fromX) * i) / 3, fromY + ((toY - fromY) * i) / 3);
    await touch('touchEnd');
  };
  const origin = async () => (await page.locator('#minimap').getAttribute('data-camera-origin'))!.split(',').map(Number);
  // Drag the picture to the right and down until it stops: the top-left corner of the map comes into view.
  for (let i = 0; i < 25; i += 1) await pan(150, 100, 550, 260);
  await expect.poll(async () => (await origin())[0]).toBeLessThan(-1);
  expect((await origin())[1]).toBeLessThan(-0.5);
  // And to the other side, past the column of buttons.
  const left = (await origin())[0];
  for (let i = 0; i < 60; i += 1) await pan(550, 260, 150, 100);
  const far = (await page.locator('#minimap').getAttribute('data-camera-origin'))!;
  expect(Number(far.split(',')[0])).toBeGreaterThan(left + 20);
});
