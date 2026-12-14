import { LANG, setLang, type Lang } from '../i18n';

// Drawn here because flag emojis do not render on Windows.
const BRAZIL = '<svg viewBox="0 0 30 21" aria-hidden="true"><rect width="30" height="21" fill="#1f9d4a"/>'
  + '<path d="M15 2.5L27 10.5L15 18.5L3 10.5Z" fill="#f7d23e"/><circle cx="15" cy="10.5" r="4.6" fill="#1f3f8f"/>'
  + '<path d="M10.6 9.6Q15 8.6 19.3 11.8" fill="none" stroke="#fff" stroke-width="0.9"/></svg>';
const UNITED_STATES = '<svg viewBox="0 0 30 21" aria-hidden="true"><rect width="30" height="21" fill="#fff"/>'
  + [0, 2, 4, 6, 8, 10, 12].map((row) => `<rect y="${(row * 21) / 13}" width="30" height="${21 / 13}" fill="#bf2b3c"/>`).join('')
  + '<rect width="13" height="11.3" fill="#27396f"/>'
  + [2, 5.6, 9.2].map((y) => [2, 5, 8, 11].map((x) => `<circle cx="${x}" cy="${y}" r="0.8" fill="#fff"/>`).join('')).join('')
  + '</svg>';

const OPTIONS: { lang: Lang; name: string; flag: string }[] = [
  { lang: 'pt', name: 'Português', flag: BRAZIL },
  { lang: 'en', name: 'English', flag: UNITED_STATES },
];

/** One flag per language; each name stays in its own language so anyone can find theirs. */
export function languagePicker(): HTMLElement {
  const group = document.createElement('div');
  group.className = 'menu-languages';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Idioma / Language');
  for (const { lang, name, flag } of OPTIONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `btn-lang-${lang}`;
    button.lang = lang === 'pt' ? 'pt-BR' : 'en';
    button.setAttribute('aria-pressed', String(lang === LANG));
    button.innerHTML = `${flag}<span>${name}</span>`;
    button.addEventListener('click', () => setLang(lang));
    group.append(button);
  }
  return group;
}
