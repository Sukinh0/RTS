import { describe, expect, it } from 'vitest';
import { domTelemetryEnabled } from './domTelemetry';

describe('domTelemetryEnabled', () => {
  it('is off for ordinary players and on for automation or diagnostic URLs', () => {
    expect(domTelemetryEnabled('', false)).toBe(false);
    expect(domTelemetryEnabled('?fps=30', false)).toBe(false);
    expect(domTelemetryEnabled('', true)).toBe(true);
    for (const flag of ['debug', 'perf', 'fxdebug', 'e2e']) expect(domTelemetryEnabled(`?${flag}=1`, false)).toBe(true);
  });
});
