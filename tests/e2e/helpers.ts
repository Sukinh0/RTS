import type { Page } from '@playwright/test';
import type { Simulation } from '../../src/core/game/Simulation';

type Locate = (page: Page, x: number, y: number) => Promise<{ x: number; y: number }>;

/** Building now happens from the base: select it before using the Construir buttons. */
export async function selectBase(page: Page, locate: Locate): Promise<void> {
  const base = await page.evaluate(() => {
    const simulation = (window as Window & { __simulation?: Simulation }).__simulation!;
    const entity = simulation.entities.all().find((e) => e.category === 'building' && e.kind === 'base' && e.team === 'blue')!;
    return { x: entity.x, y: entity.y };
  });
  const point = await locate(page, base.x, base.y);
  await page.mouse.click(point.x, point.y);
}
