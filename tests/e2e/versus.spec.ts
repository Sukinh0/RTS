import { expect, test, type Page } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

const ticks = (page: Page) => page.evaluate(() => (window as Window & { __simulation?: Simulation }).__simulation!.clock.ticks);

async function screenCell(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const root = page.locator('#game');
  const canvas = root.locator('canvas');
  await expect(root).toHaveAttribute('data-zoom', /\d/);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas is not visible');
  // Phaser camera.scrollX/Y do not equal the world coordinates at the screen
  // top-left when zoomed. Ask Phaser for the world point under canvas center,
  // then map the target using zoom and canvas dimensions. No evaluate() needed.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(root).toHaveAttribute('data-pointer-world', /,/);
  const [worldX, worldY] = (await root.getAttribute('data-pointer-world'))!.split(',').map(Number);
  const zoom = Number(await root.getAttribute('data-zoom'));
  const backingWidth = Number(await canvas.getAttribute('width'));
  const backingHeight = Number(await canvas.getAttribute('height'));
  if (!zoom || !backingWidth || !backingHeight) throw new Error('Invalid Phaser canvas geometry');
  return {
    x: box.x + box.width / 2 + ((x + 0.5) * 12 - worldX) * zoom * box.width / backingWidth,
    y: box.y + box.height / 2 + ((y + 0.5) * 12 - worldY) * zoom * box.height / backingHeight,
  };
}

test('two tabs play one match and an order given in one moves the unit in the other', async ({ context }) => {
  const errors: string[] = [];
  const [blue, red] = [await context.newPage(), await context.newPage()];
  for (const page of [blue, red]) page.on('pageerror', (error) => errors.push(error.message));
  await blue.goto('/?sala=teste&mapa=fixo&raca=raffitz');
  await expect(blue.locator('#versus-status')).toContainText('Esperando o outro jogador');
  await red.goto('/?sala=teste&mapa=fixo&lado=vermelho&raca=tengui');

  // The tab behind keeps playing too.
  await expect.poll(() => ticks(blue), { timeout: 15_000 }).toBeGreaterThan(60);
  await expect.poll(() => ticks(red), { timeout: 15_000 }).toBeGreaterThan(60);

  // Red selects its worker and sends it away with the mouse; blue's copy of the match gets the order.
  await red.bringToFront();
  const worker = (page: Page) => page.evaluate(() => {
    const unit = (window as Window & { __simulation?: Simulation }).__simulation!.entities.get('red-worker-1')!;
    return { x: unit.x, y: unit.y };
  });
  const start = await worker(red);
  const at = await screenCell(red, start.x, start.y);
  await red.mouse.click(at.x, at.y);
  await expect(red.locator('#game')).toHaveAttribute('data-selected-ids', 'red-worker-1');
  const goal = await screenCell(red, start.x - 6, start.y);
  await red.mouse.click(goal.x, goal.y, { button: 'right' });
  await expect.poll(async () => (await worker(blue)).x, { timeout: 15_000 }).toBeLessThan(start.x);

  for (const page of [blue, red]) {
    await expect(page.locator('#versus-status')).toBeHidden();
    await expect(page.locator('#btn-pause')).toBeHidden();
  }
  // Hashes are compared every second: still in step after a few of them.
  const from = await ticks(blue);
  await expect.poll(() => ticks(blue), { timeout: 20_000 }).toBeGreaterThan(from + 150);
  await expect(blue.locator('#versus-status')).toBeHidden();
  const races = await blue.evaluate(() => (window as Window & { __simulation?: Simulation }).__simulation!.races);
  expect(races).toEqual({ blue: 'raffitz', red: 'tengui' });
  expect(errors).toEqual([]);
});

test('a room is created from the menu and the invitation takes the friend to the red side', async ({ page }) => {
  // The menu only shows to a person: hide from the page that a test is driving it.
  await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  await page.goto('/');
  await page.locator('#btn-menu-friend').click();
  await page.locator('#btn-room-create').click();
  await page.waitForURL(/\?sala=[a-z2-9]{6}$/);
  await expect(page.locator('#race-picker')).toBeVisible();
  await expect(page.locator('#btn-room-invite')).toBeVisible();
  const code = new URL(page.url()).searchParams.get('sala')!;
  await page.goto('/');
  await page.locator('#btn-menu-friend').click();
  await page.locator('#room-code').fill(code.toUpperCase());
  await page.locator('#btn-room-join').click();
  await page.waitForURL(`**/?sala=${code}&lado=vermelho`);
});

test('a reloaded page returns to the match, and giving up ends it on both screens', async ({ context }) => {
  const [blue, red] = [await context.newPage(), await context.newPage()];
  await blue.goto('/?sala=volta&mapa=fixo&raca=raffitz');
  await red.goto('/?sala=volta&mapa=fixo&lado=vermelho&raca=tengui');
  await expect.poll(() => ticks(red), { timeout: 15_000 }).toBeGreaterThan(90);
  const before = await ticks(red);
  await red.reload();
  await expect.poll(() => ticks(red), { timeout: 20_000 }).toBeGreaterThan(before + 90);
  await expect(red.locator('#versus-status')).toBeHidden();
  await expect(blue.locator('#versus-status')).toBeHidden();

  await red.locator('#btn-surrender').click();
  await expect(red.locator('#btn-surrender')).toHaveText('Desistir mesmo?');
  await red.screenshot({ path: 'test-results/desistir.png' });
  await red.locator('#btn-surrender').click();
  await expect(red.locator('#result-summary')).toHaveText('Você desistiu.');
  await expect(blue.locator('#result-summary')).toHaveText('O adversário desistiu.');
});

test('both players close the game and take the match up again from the menu', async ({ context }) => {
  const open = async (url: string) => {
    const page = await context.newPage();
    // The menu only shows to a person.
    await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
    await page.goto(url);
    return page;
  };
  // Each side on its own context, so that each device keeps its own match.
  const other = await context.browser()!.newContext();
  const blue = await context.newPage();
  const red = await other.newPage();
  await blue.goto('/?sala=guardada&mapa=fixo&raca=raffitz');
  await red.goto('http://127.0.0.1:4173/?sala=guardada&mapa=fixo&lado=vermelho&raca=tengui');
  await expect.poll(() => ticks(blue), { timeout: 15_000 }).toBeGreaterThan(200);
  const before = await ticks(blue);
  await blue.close();
  await red.close();

  const blueAgain = await open('/?mapa=fixo');
  await blueAgain.locator('#btn-menu-resume').click();
  const redAgain = await other.newPage();
  await redAgain.goto('http://127.0.0.1:4173/?sala=guardada&mapa=fixo&lado=vermelho');
  await expect.poll(() => ticks(blueAgain), { timeout: 20_000 }).toBeGreaterThan(before);
  await expect.poll(() => ticks(redAgain), { timeout: 20_000 }).toBeGreaterThan(before);
  await expect(blueAgain.locator('#versus-status')).toBeHidden();
  await other.close();
});

test('every letter of a room code can be typed in the join field', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  await page.goto('/');
  await page.locator('#btn-menu-friend').click();
  const field = page.locator('#room-code');
  await field.click();
  // Keys the game uses for the camera and commands, then the rest of the alphabet of the codes.
  await page.keyboard.type('wasdqeabcdefghjkmnpqrstuvwxyz23456789 .,m');
  await expect(field).toHaveValue('wasdqeabcdefghjkmnpqrstuvwxyz23456789 .,m');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Backspace');
  // The arrow moved the cursor before the last letter: Backspace takes the comma, the camera does not move.
  await expect(field).toHaveValue('wasdqeabcdefghjkmnpqrstuvwxyz23456789 .m');
  await field.fill('');
  await field.pressSequentially('Abc 234');
  await page.keyboard.press('Enter');
  await page.waitForURL(/\?sala=abc234&lado=vermelho$/);
});
