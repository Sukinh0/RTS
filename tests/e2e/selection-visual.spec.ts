import { expect, test, type Page } from '@playwright/test';

async function screenCell(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const root = page.locator('#game');
  const canvas = root.locator('canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas is not visible');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(root).toHaveAttribute('data-pointer-world', /,/);
  const pointerWorld = (await root.getAttribute('data-pointer-world'))!.split(',').map(Number);
  const zoom = Number(await root.getAttribute('data-zoom'));
  const backing = await canvas.evaluate((element) => ({ width: (element as HTMLCanvasElement).width, height: (element as HTMLCanvasElement).height }));
  return {
    x: box.x + box.width / 2 + ((x + 0.5) * 12 - pointerWorld[0]) * zoom * box.width / backing.width,
    y: box.y + box.height / 2 + ((y + 0.5) * 12 - pointerWorld[1]) * zoom * box.height / backing.height,
  };
}

interface Host {
  __simulation: {
    entities: {
      get(id: string): { x: number; y: number } | undefined;
      isFreeForUnit(x: number, y: number, id: string): boolean;
      spawnUnit(team: string, kind: string, x: number, y: number): { x: number; y: number; hp: number; maxHp: number };
    };
  };
}

test('selection panel shows health, state and stance as a bar and chips, and keeps the text for screen readers', async ({ page }) => {
  await page.goto('/?noai=1');
  await expect(page.locator('#game')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#selection-visual')).toBeHidden();

  const soldier = await page.evaluate(() => {
    const sim = (window as unknown as Host).__simulation;
    const base = sim.entities.get('blue-base')!;
    for (let y = base.y - 6; y <= base.y + 9; y += 1) {
      for (let x = base.x - 6; x <= base.x + 9; x += 1) {
        if (!sim.entities.isFreeForUnit(x, y, '')) continue;
        const unit = sim.entities.spawnUnit('blue', 'soldier', x, y);
        unit.hp = Math.round(unit.maxHp / 2);
        return { x: unit.x, y: unit.y, hp: unit.hp, max: unit.maxHp };
      }
    }
    throw new Error('no free cell');
  });
  const point = await screenCell(page, Math.floor(soldier.x), Math.floor(soldier.y));
  await page.mouse.click(point.x, point.y);

  const panel = page.locator('#selection-visual');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.sv-hp b')).toHaveText(`${soldier.hp}/${soldier.max}`);
  await expect(panel.locator('.sv-hp')).toHaveAttribute('data-tone', 'mid');
  await expect(panel.locator('.sv-chip').first()).toContainText('Parado');
  await expect(panel.locator('.sv-chip')).toHaveCount(2);
  // The old text line stays in the page for screen readers and for the other specs.
  await expect(page.locator('#selection-details')).toContainText(`HP ${soldier.hp}/${soldier.max}`);
});
