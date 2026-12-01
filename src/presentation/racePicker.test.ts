import { describe, expect, it } from 'vitest';
import { RACES, uniqueUnitOf } from '../core/races/races';
import { RACE_SHEETS } from './racePicker';

describe('race sheets', () => {
  it('shows each race the unique unit it really trains', () => {
    for (const race of RACES) expect(RACE_SHEETS[race].unit.kind).toBe(uniqueUnitOf(race));
  });

  it('quotes the configured percentages', () => {
    expect(RACE_SHEETS.raffitz.bonus).toContain('25%');
    expect(RACE_SHEETS.tengui.bonus).toContain('20% mais vida');
    expect(RACE_SHEETS.puggnas.bonus).toContain('25% mais baratas');
  });
});
