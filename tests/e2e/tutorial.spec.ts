import { expect, test, type Page } from '@playwright/test';

/** Picks the first race; on a phone the choice needs a second tap to confirm. */
async function pickRace(page: Page) {
  await page.locator('#race-picker button').first().click();
  const confirm = page.locator('#btn-race-confirm');
  if (await confirm.isVisible()) await confirm.click();
}

test('after Play the tutorial is offered and "Yes" leads to the race choice and then the practice', async ({ page }) => {
  await page.goto('/?escolher&tutorial=1');
  await page.locator('#btn-menu-play').click();
  await expect(page.locator('#tutorial h1')).toHaveText('Você deseja um breve tutorial?');
  await expect(page.locator('#race-picker')).toHaveCount(0);
  await page.locator('#btn-tutorial-yes').click();
  await page.waitForURL(/treino=1/);
  await expect(page.locator('#race-picker')).toBeVisible();
  await pickRace(page);
  await expect(page.locator('#coach')).toBeVisible();
  await expect(page.locator('#coach')).toHaveAttribute('data-step', 'select');
  const match = await page.evaluate(() => {
    const sim = (window as unknown as { __simulation: { aiControllers: Map<string, unknown>; map: { definition: { id: string; villages?: unknown[] } }; entities: { all(): Array<{ kind: string; team: string }> } } }).__simulation;
    return { ai: sim.aiControllers.size, map: sim.map.definition.id, villages: sim.entities.all().filter((entity) => entity.kind === 'village').length };
  });
  expect(match).toEqual({ ai: 0, map: 'PRACTICE_ISLAND', villages: 0 });
  // The enemy waits beside his base, in the dark until the player explores.
  const enemy = await page.evaluate(() => {
    const sim = (window as unknown as { __simulation: { entities: { get(id: string): unknown; all(): Array<{ team: string; kind: string }> }; fog: { isEntityVisible(team: string, entity: unknown): boolean } } }).__simulation;
    return { soldiers: sim.entities.all().filter((entity) => entity.team === 'red' && entity.kind === 'soldier').length, seen: sim.fog.isEntityVisible('blue', sim.entities.get('red-base')) };
  });
  expect(enemy).toEqual({ soldiers: 2, seen: false });
});

test('leaving the practice reloads the game without the practice', async ({ page }) => {
  await page.goto('/?escolher&tutorial=1');
  await page.locator('#btn-menu-play').click();
  await page.locator('#btn-tutorial-yes').click();
  await page.waitForURL(/treino=1/);
  await pickRace(page);
  await page.locator('#btn-coach-leave').click();
  await page.waitForURL((url) => !url.search.includes('treino'));
  await expect(page.locator('#coach')).toHaveCount(0);
});

test('"No, I already know" goes straight to the race choice, and "do not show again" is kept', async ({ page }) => {
  await page.goto('/?escolher&tutorial=1');
  await page.locator('#btn-menu-play').click();
  await page.locator('#tutorial-skip').check();
  await page.locator('#btn-tutorial-no').click();
  await expect(page.locator('#race-picker')).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem('rts-tutorial-skip'))).toBe('1');
  await pickRace(page);
  await expect(page.locator('#coach')).toHaveCount(0);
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

test('the practice ticks its first steps as the player selects and gathers (and never steps back)', async ({ page }) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?escolher&treino=1');
  await pickRace(page);
  const coach = page.locator('#coach');
  await expect(coach).toHaveAttribute('data-step', 'select');
  await page.mouse.click(412, 252);
  await expect(coach).toHaveAttribute('data-step', 'wood');
  await page.mouse.click(430, 130, { button: 'right' });
  await expect(coach).toHaveAttribute('data-step', 'gold', { timeout: 15000 });
  await page.mouse.click(412, 289);
  await page.mouse.click(339, 454, { button: 'right' });
  await expect(coach).toHaveAttribute('data-step', 'build', { timeout: 15000 });
  // The worker is sent elsewhere: what was learned stays learned.
  await page.mouse.click(412, 289);
  await page.mouse.click(600, 300, { button: 'right' });
  await page.waitForTimeout(1500);
  await expect(coach).toHaveAttribute('data-step', 'build');
});
