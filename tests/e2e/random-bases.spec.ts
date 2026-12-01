import { expect, test } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

const bases = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const simulation = (window as Window & { __simulation?: Simulation }).__simulation!;
  return (['blue', 'red'] as const).map((team) => {
    const base = simulation.entities.get(`${team}-base`)!;
    return [base.x, base.y];
  });
});

test('bases são sorteadas pela semente, a câmera começa na sua e o inimigo fica escondido', async ({ page }) => {
  const open = async (seed: number) => {
    await page.goto(`/?noai=1&mapa=sorteado&seed=${seed}`);
    await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
    await expect.poll(() => page.locator('#minimap').getAttribute('data-camera-center')).toBeTruthy();
    return bases(page);
  };
  const first = await open(21);
  const [blue, red] = first;
  expect(blue[0]).toBeLessThan(40);
  expect(red[0]).toBeGreaterThanOrEqual(160);
  const center = (await page.locator('#minimap').getAttribute('data-camera-center'))!.split(',').map(Number);
  // A câmera pode encostar na borda do mapa, por isso a folga na horizontal.
  expect(Math.abs(center[0] - blue[0])).toBeLessThan(90);
  expect(Math.abs(center[1] - blue[1])).toBeLessThan(60);
  await expect(page.locator('#minimap')).toHaveAttribute('data-visible-enemies', '0');
  await page.screenshot({ path: 'test-results/bases-sorteadas.png' });
  expect(await open(21)).toEqual(first);
  expect(await open(77)).not.toEqual(first);
});

test('o endereço abre uma versão de água específica', async ({ page }) => {
  await page.goto('/?noai=1&mapa=sorteado&seed=21&agua=3C');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  expect(await page.evaluate(() => (window as Window & { __simulation?: Simulation }).__simulation!.map.definition?.waterId)).toBe('3C');
  await page.screenshot({ path: 'test-results/agua-3c.png' });
});
