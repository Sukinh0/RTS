export type Lang = 'pt' | 'en';

const STORAGE_KEY = 'ermalem.lang';

/** `?lang=` wins, then the flag the player clicked, then the browser language. */
export function pickLang(search: string, stored: string | null, browser: string | undefined): Lang {
  const asked = new URLSearchParams(search).get('lang');
  for (const value of [asked, stored]) if (value === 'pt' || value === 'en') return value;
  return !browser || browser.toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

function readStored(): string | null {
  try { return window.localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

/** Fixed for the life of the page: changing it reloads, so no screen needs redrawing. */
export const LANG: Lang = typeof window === 'undefined'
  ? 'pt'
  : pickLang(window.location.search, readStored(), window.navigator.language);

/** Presentation only: never use it inside the simulation, both players of a match must stay identical. */
export function tr(pt: string, en: string): string {
  return LANG === 'en' ? en : pt;
}

export function setLang(lang: Lang): void {
  if (lang === LANG) return;
  try { window.localStorage.setItem(STORAGE_KEY, lang); } catch { /* the address below still carries it */ }
  const url = new URL(window.location.href);
  url.searchParams.set('lang', lang);
  window.location.replace(url.toString());
}
