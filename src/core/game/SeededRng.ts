/** Mulberry32: small, reproducible PRNG for simulation decisions. */
export class SeededRng {
  private state: number;

  constructor(seed: number) {
    if (!Number.isSafeInteger(seed)) {
      throw new RangeError('seed must be a safe integer');
    }
    this.state = seed >>> 0;
  }

  /** The current state, to check that two copies of a match still agree. */
  snapshot(): number {
    return this.state;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  }
}
