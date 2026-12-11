import { describe, expect, it } from 'vitest';
import { MAP_DEFINITION } from '../config/map';
import { EntityStore } from '../core/entities/EntityStore';
import { MapGrid } from '../map/MapGrid';
import { SelectionModel } from './SelectionModel';

function setup(): SelectionModel {
  return new SelectionModel(new EntityStore(new MapGrid(MAP_DEFINITION)), 'blue');
}

describe('Fase 2 selection', () => {
  it('selects a unit or building with one click and clears on empty click', () => {
    const selection = setup();
    selection.selectAt(25, 99);
    expect(selection.selectedIds).toEqual(['blue-worker-1']);
    selection.selectAt(21, 101);
    expect(selection.selectedIds).toEqual(['blue-base']);
    selection.selectAt(30, 101);
    expect(selection.selectedIds).toEqual([]);
  });

  it('rejects enemy ownership even when additive', () => {
    const selection = setup();
    selection.selectAt(25, 99);
    selection.selectAt(174, 99, true);
    expect(selection.selectedIds).toEqual(['blue-worker-1']);
    selection.selectAt(174, 99);
    expect(selection.selectedIds).toEqual([]);
  });

  it('box-selects friendly units and excludes buildings and enemies', () => {
    const selection = setup();
    selection.selectRect(26, 102, 19, 98);
    expect(selection.selectedIds).toEqual(['blue-worker-1', 'blue-worker-2']);
    selection.selectRect(0, 0, 199, 199);
    expect(selection.selectedIds).toEqual(['blue-worker-1', 'blue-worker-2']);
  });

  it('supports Shift toggle on click and additive box selection', () => {
    const selection = setup();
    selection.selectAt(25, 99);
    selection.selectAt(25, 101, true);
    expect(selection.selectedIds).toEqual(['blue-worker-1', 'blue-worker-2']);
    selection.selectAt(25, 99, true);
    expect(selection.selectedIds).toEqual(['blue-worker-2']);
    selection.selectRect(24, 98, 26, 100, true);
    expect(selection.selectedIds).toEqual(['blue-worker-2', 'blue-worker-1']);
  });

  it('manages active formation property', () => {
    const selection = setup();
    expect(selection.formation).toBe('line');
    selection.setFormation('wedge');
    expect(selection.formation).toBe('wedge');
    selection.setFormation('block');
    expect(selection.formation).toBe('block');
    selection.setFormation('double-rank');
    expect(selection.formation).toBe('double-rank');
    selection.setFormation(null);
    expect(selection.formation).toBeNull();
  });

  it('records and selects control groups 1 through 9', () => {
    const selection = setup();
    selection.selectAt(25, 99); // blue-worker-1
    expect(selection.recordControlGroup(1)).toBe(true);
    expect(selection.getControlGroup(1)).toEqual(['blue-worker-1']);

    selection.selectAt(25, 101); // blue-worker-2
    expect(selection.recordControlGroup(2)).toBe(true);

    // Recall group 1
    selection.selectControlGroup(1);
    expect(selection.selectedIds).toEqual(['blue-worker-1']);

    // Recall group 2
    selection.selectControlGroup(2);
    expect(selection.selectedIds).toEqual(['blue-worker-2']);

    // Additive selection of group 1
    selection.selectControlGroup(1, true);
    expect(selection.selectedIds).toContain('blue-worker-1');
    expect(selection.selectedIds).toContain('blue-worker-2');
  });
});

describe('selecting a platoon', () => {
  function withPlatoon() {
    const entities = new EntityStore(new MapGrid(MAP_DEFINITION));
    const a = entities.spawnUnit('blue', 'soldier', 60, 60);
    const b = entities.spawnUnit('blue', 'archer', 62, 60);
    const c = entities.spawnUnit('blue', 'soldier', 64, 60);
    const selection = new SelectionModel(entities, 'blue');
    selection.setPlatoonResolver((id) => (id === a.id || id === b.id ? [a.id, b.id] : null));
    return { selection, a, b, c };
  }

  it('picks the whole platoon when one member is clicked', () => {
    const { selection, a, b } = withPlatoon();
    selection.selectAt(62, 60);
    expect([...selection.selectedIds].sort()).toEqual([a.id, b.id].sort());
  });

  it('picks only the unit with Ctrl+click', () => {
    const { selection, b } = withPlatoon();
    selection.selectAt(62, 60, false, true);
    expect(selection.selectedIds).toEqual([b.id]);
  });

  it('leaves a unit with no platoon alone, and shift-click toggles the whole platoon', () => {
    const { selection, a, b, c } = withPlatoon();
    selection.selectAt(64, 60);
    expect(selection.selectedIds).toEqual([c.id]);
    selection.selectAt(60, 60, true);
    expect([...selection.selectedIds].sort()).toEqual([a.id, b.id, c.id].sort());
    selection.selectAt(60, 60, true);
    expect(selection.selectedIds).toEqual([c.id]);
  });
});
