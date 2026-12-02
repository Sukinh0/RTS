import type { Race } from '../core/races/races';

/**
 * Emblemas originais das raças, desenhados em SVG a partir do compêndio de lore:
 * Raffitz (rato com presas Orc e óculos de proteção), Tengui (Rama: seis caudas, raposa negra,
 * lua) e Puggnas (o olho verde que guarda o tempo). Não usam arte do pacote.
 */
const INK = '#2a1a12';

const frame = (field: string, art: string) =>
  `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">`
  + `<circle cx="32" cy="32" r="30" fill="${field}" stroke="${INK}" stroke-width="3"/>`
  + `<circle cx="32" cy="32" r="26" fill="none" stroke="#e8c77a" stroke-width="2"/>`
  + `<g stroke="${INK}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${art}</g></svg>`;

// Six separate tails fanned behind the head, each with a pale tip so they read one by one.
const tails = [-100, -66, -34, 34, 66, 100]
  .map((angle) => `<g transform="rotate(${angle} 32 40)">`
    + '<path d="M32 40C27 33 26 23 32 13C38 23 37 33 32 40Z" fill="#2a1d38" stroke="#d9c2f5" stroke-width="1.2"/>'
    + '<path d="M32 13C29.500 17 28.800 19 28.800 21L32 19L35.200 21C35.200 19 34.500 17 32 13Z" fill="#f1e6ff" stroke="none"/></g>')
  .join('');

export const RACE_EMBLEMS: Record<Race, string> = {
  raffitz: frame('#9a501f',
    // Big round rat ears (one torn), a snout, goggles and Orc tusks rising from a heavy jaw.
    '<path d="M24 28C10 33 4 24 7 16C10 7 22 8 27 20Z" fill="#88966c"/>'
    + '<path d="M40 28C54 33 60 24 57 17L52 17L55 12C49 7 40 10 37 20Z" fill="#88966c"/>'
    + '<path d="M21 25C13 28 10 22 12 17C14 13 20 14 23 21ZM43 25C51 28 54 22 52 20L47 19L48 15C45 14 42 16 41 21Z" fill="#d98b7e" stroke="none"/>'
    + '<path d="M17 32C17 21 24 17 32 17S47 21 47 32L45 45L48 49C42 57 22 57 16 49L19 45Z" fill="#a3b085"/>'
    + '<path d="M29 17L30 11L33 15L36 11L36 18" fill="#5f6a48"/>'
    + '<path d="M13 30H51" fill="none" stroke-width="4"/>'
    + '<circle cx="24" cy="30" r="6.500" fill="#f0b84a"/><circle cx="40" cy="30" r="6.500" fill="#f0b84a"/>'
    + '<path d="M21 28l3-3M37 28l3-3" fill="none" stroke="#fff3c4"/>'
    + '<path d="M24 45C24 37 28 35 32 35S40 37 40 45Q32 51 24 45Z" fill="#c3cba6"/>'
    + '<path d="M28 38Q32 35 36 38L32 43Z" fill="#d1756a"/>'
    + '<path d="M24 43L10 40M24 46L11 49M40 43L54 40M40 46L53 49" fill="none" stroke="#fff6dc" stroke-width="1.200"/>'
    + '<path d="M22 52L19 39Q27 44 28 52ZM42 52L45 39Q37 44 36 52Z" fill="#fff6dc"/>'),
  tengui: frame('#644488',
    '<circle cx="32" cy="22" r="13" fill="#f6dc72" stroke="none"/>'
    + tails
    + '<path d="M18 29L19 15L28 25H36L45 15L46 29L39 44L32 52L25 44Z" fill="#16101c"/>'
    + '<path d="M23 33L29 34L27 38ZM41 33L35 34L37 38Z" fill="#ffd83a" stroke="none"/>'),
  puggnas: frame('#44693a',
    '<path d="M32 7L36 16H28ZM13 15L22 19L17 24ZM51 15L42 19L47 24Z" fill="#e8c77a"/>'
    + '<path d="M9 36Q32 13 55 36Q32 59 9 36Z" fill="#f4e6c0"/>'
    + '<circle cx="32" cy="36" r="12" fill="#4fae5c"/>'
    + '<path d="M26 28H38L32 36L38 44H26L32 36Z" fill="#12301c"/>'
    + '<path d="M29 42L32 39L35 42Z" fill="#e8c77a" stroke="none"/>'),
};

export function raceEmblem(race: Race): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'race-emblem';
  span.innerHTML = RACE_EMBLEMS[race];
  return span;
}
