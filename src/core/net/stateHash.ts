import type { Simulation } from '../game/Simulation';

/**
 * A short fingerprint of the match (FNV-1a). Two machines running the same match compare it every
 * few seconds: a different value at the same tick means they are no longer playing the same game.
 *
 * The state is folded straight into the hash, one primitive at a time, in a canonical order
 * (object keys, map entries and set members sorted by code unit). No JSON text is built.
 */
const PRIME = 0x01000193;

const scratch = new DataView(new ArrayBuffer(8));

class Fnv {
  hash = 0x811c9dc5;

  byte(value: number): void {
    this.hash = Math.imul(this.hash ^ (value & 0xff), PRIME);
  }

  int(value: number): void {
    this.byte(value); this.byte(value >>> 8); this.byte(value >>> 16); this.byte(value >>> 24);
  }

  number(value: number): void {
    if (Number.isInteger(value) && Math.abs(value) < 0x80000000) {
      this.byte(1);
      this.int(value);
      return;
    }
    this.byte(2);
    scratch.setFloat64(0, value);
    this.int(scratch.getUint32(0));
    this.int(scratch.getUint32(4));
  }

  string(value: string): void {
    this.byte(3);
    this.int(value.length);
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      this.byte(code); this.byte(code >>> 8);
    }
  }

  value(input: unknown): void {
    switch (typeof input) {
      case 'number': this.number(input); return;
      case 'string': this.string(input); return;
      case 'boolean': this.byte(input ? 4 : 5); return;
      case 'bigint': this.string(input.toString()); return;
      case 'undefined': case 'function': case 'symbol': this.byte(6); return;
    }
    if (input === null) { this.byte(7); return; }
    if (Array.isArray(input)) {
      this.byte(8);
      this.int(input.length);
      for (const item of input) this.value(item);
      return;
    }
    if (input instanceof Map) {
      const entries = [...input].sort(([a], [b]) => compare(String(a), String(b)));
      this.byte(9);
      this.int(entries.length);
      for (const [key, item] of entries) { this.value(key); this.value(item); }
      return;
    }
    if (input instanceof Set) {
      const items = [...input].sort((a, b) => compare(String(a), String(b)));
      this.byte(10);
      this.int(items.length);
      for (const item of items) this.value(item);
      return;
    }
    // Like JSON, properties holding undefined or functions do not exist for the fingerprint.
    const record = input as Record<string, unknown>;
    const keys = Object.keys(record).filter((key) => {
      const item = record[key];
      return item !== undefined && typeof item !== 'function' && typeof item !== 'symbol';
    }).sort(compare);
    this.byte(11);
    this.int(keys.length);
    for (const key of keys) { this.string(key); this.value(record[key]); }
  }
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function stateHash(simulation: Simulation): string {
  const fnv = new Fnv();
  fnv.number(simulation.clock.ticks);
  fnv.value(simulation.rng.snapshot());
  fnv.value(simulation.teams);
  fnv.value(simulation.races);
  const entities = [...simulation.entities.all()].sort((a, b) => compare(a.id, b.id));
  fnv.int(entities.length);
  for (const entity of entities) fnv.value(entity);
  fnv.value(simulation.platoons.all());
  const villages = simulation.villages.all();
  fnv.int(villages.length);
  for (const village of villages) fnv.value(simulation.villages.stateOf(village.id));
  fnv.value(simulation.formations.getAllGroups());
  fnv.value(simulation.result?.winner ?? null);
  return (fnv.hash >>> 0).toString(16).padStart(8, '0');
}
