import { describe, expect, it } from 'vitest';
import { RACES, uniqueUnitOf } from '../core/races/races';
import { RACE_SHEETS } from './racePicker';

describe('race sheets', () => {
  it('shows each race the unique unit it really trains', () => {
    for (const race of RACES) expect(RACE_SHEETS[race].unit.kind).toBe(uniqueUnitOf(race));
  });

  it('quotes the configured percentages', () => {
    const values = (race: 'raffitz' | 'tengui' | 'puggnas') => RACE_SHEETS[race].stats.map((stat) => stat.value);
    expect(values('raffitz')).toEqual(['+25%']);
    expect(values('tengui')).toEqual(['+20%', '+20%']);
    expect(values('puggnas')).toEqual(['−25%', '+25%']);
  });
});
