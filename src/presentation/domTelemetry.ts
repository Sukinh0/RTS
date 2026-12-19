/** `data-*` attributes that exist for automated tests and diagnostics. Real players never
 * need them, and writing them every frame costs string building and DOM mutation. */
export function domTelemetryEnabled(search: string = typeof window === 'undefined' ? '' : window.location.search,
  webdriver: boolean = typeof navigator !== 'undefined' && navigator.webdriver === true): boolean {
  if (webdriver) return true;
  const params = new URLSearchParams(search);
  return ['debug', 'perf', 'fxdebug', 'e2e'].some((name) => params.has(name));
}

/** Computed once per page load. */
export const DOM_TELEMETRY = domTelemetryEnabled();
