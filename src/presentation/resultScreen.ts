import { tr } from '../i18n';
/**
 * A parte visual da tela de resultado: o duelo dos castelos, os destaques e as barras de disputa.
 * Os números completos continuam na tabela recolhida do index.html.
 */
import type { MatchStatsSnapshot, TeamMatchStats } from '../core/game/MatchStats';
import type { Team } from '../map/MapGrid';
import type { Race } from '../core/races/races';
import { RACE_NAMES } from '../core/races/races';
import { otherSide } from './playerSide';
import { raceEmblem } from './raceEmblems';

export interface Duel {
  id: 'kills' | 'army' | 'gold' | 'wood' | 'stone';
  label: string;
  /** Name of the `--art-*` icon published by hudArt.ts, with a glyph for when there is no pack. */
  icon: string;
  glyph: string;
  you: number;
  enemy: number;
}

export function duels(stats: MatchStatsSnapshot, player: Team = 'blue'): Duel[] {
  const foe = otherSide(player);
  const row = (id: Duel['id'], label: string, icon: string, glyph: string, field: keyof TeamMatchStats): Duel =>
    ({ id, label, icon, glyph, you: Math.floor(stats[player][field]), enemy: Math.floor(stats[foe][field]) });
  return [
    row('kills', tr('Tropas abatidas', 'Troops killed'), 'sword', '⚔', 'troopsKilled'),
    row('army', tr('Tropas treinadas', 'Troops trained'), 'shield', '♜', 'troopsProduced'),
    row('gold', tr('Ouro coletado', 'Gold collected'), 'gold', '✦', 'coinsCollected'),
    row('wood', tr('Madeira coletada', 'Wood collected'), 'wood', '▰', 'woodCollected'),
    row('stone', tr('Pedra coletada', 'Stone collected'), 'stone', '◆', 'stoneCollected'),
  ];
}

/** The player's slice of the bar, from 0 to 1. Nothing on either side splits it in half. */
export function share({ you, enemy }: Pick<Duel, 'you' | 'enemy'>): number {
  return you + enemy > 0 ? you / (you + enemy) : 0.5;
}

export type Side = 'you' | 'enemy' | 'tie';
const lead = (you: number, enemy: number): Side => (you > enemy ? 'you' : enemy > you ? 'enemy' : 'tie');

export interface Highlight { title: string; icon: string; glyph: string; side: Side }

/** Who came out ahead in combat, in army and in gathering. */
export function highlights(stats: MatchStatsSnapshot, player: Team = 'blue'): Highlight[] {
  const foe = otherSide(player);
  const gathered = (team: Team) => stats[team].coinsCollected + stats[team].woodCollected + stats[team].stoneCollected;
  return [
    { title: tr('Combate', 'Combat'), icon: 'sword', glyph: '⚔', side: lead(stats[player].troopsKilled, stats[foe].troopsKilled) },
    { title: tr('Exército', 'Army'), icon: 'shield', glyph: '♜', side: lead(stats[player].troopsProduced, stats[foe].troopsProduced) },
    { title: tr('Economia', 'Economy'), icon: 'gold', glyph: '✦', side: lead(gathered(player), gathered(foe)) },
  ];
}

const SIDE_TEXT: Record<Side, string> = { you: tr('Você', 'You'), enemy: tr('Inimigo', 'Enemy'), tie: tr('Empate', 'Tie') };

const CROWN = '<svg viewBox="0 0 64 40" aria-hidden="true" focusable="false">'
  + '<path d="M8 34L4 8L20 20L32 3L44 20L60 8L56 34Z" fill="#f6cf52" stroke="#161c2e" stroke-width="4" stroke-linejoin="round"/>'
  + '<path d="M11 30H53" stroke="#fff0a8" stroke-width="4"/></svg>';

function add<K extends keyof HTMLElementTagNameMap>(
  parent: Element, tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function icon(parent: Element, art: string, glyph: string, className = 'result-icon'): void {
  const element = add(parent, 'span', className);
  element.setAttribute('aria-hidden', 'true');
  element.dataset.glyph = glyph;
  element.style.setProperty('--art', `var(--art-${art})`);
}

function castle(parent: Element, team: Team, race: Race | null, won: boolean, mine: boolean): void {
  const side = add(parent, 'div', `result-side ${won ? 'is-winner' : 'is-fallen'}`);
  side.dataset.team = team;
  const stage = add(side, 'div', 'result-stage');
  if (won) add(stage, 'span', 'result-crown').innerHTML = CROWN;
  icon(stage, `${team}-base`, '♜', 'result-castle');
  if (!won) for (let i = 0; i < 4; i += 1) add(stage, 'span', 'result-smoke').setAttribute('aria-hidden', 'true');
  const name = add(side, 'div', 'result-name');
  if (race) name.append(raceEmblem(race));
  add(name, 'strong', '', mine ? tr('Você', 'You') : tr('Inimigo', 'Enemy'));
  if (race) add(name, 'small', '', RACE_NAMES[race]);
}

export interface ResultVisual {
  winner: Team;
  stats: MatchStatsSnapshot;
  races: Record<Team, Race | null>;
  /** Match length already written as m:ss. */
  duration: string;
  /** The side the person at this screen played. */
  player?: Team;
}

export function renderResult(container: HTMLElement, { winner, stats, races, duration, player = 'blue' }: ResultVisual): void {
  container.replaceChildren();
  container.closest('.result-card')?.setAttribute('data-outcome', winner === player ? 'victory' : 'defeat');

  const field = add(container, 'div', 'result-field');
  const foe = otherSide(player);
  castle(field, player, races[player], winner === player, true);
  const middle = add(field, 'div', 'result-clock');
  add(middle, 'span', 'result-hourglass', '⌛').setAttribute('aria-hidden', 'true');
  const time = add(middle, 'strong', '', duration);
  time.id = 'result-duration';
  time.setAttribute('aria-label', tr(`Duração: ${duration}`, `Duration: ${duration}`));
  castle(field, foe, races[foe], winner === foe, false);

  const medals = add(container, 'ul', 'result-medals');
  for (const { title, icon: art, glyph, side } of highlights(stats, player)) {
    const medal = add(medals, 'li', 'result-medal');
    medal.dataset.side = side;
    icon(medal, art, glyph);
    add(medal, 'span', 'result-medal-title', title);
    add(medal, 'strong', 'result-medal-side', SIDE_TEXT[side]);
  }

  const list = add(container, 'ul', 'result-duels');
  for (const duel of duels(stats, player)) {
    const item = add(list, 'li', 'result-duel');
    item.dataset.duel = duel.id;
    item.title = duel.label;
    item.setAttribute('aria-label', tr(`${duel.label}: você ${duel.you}, inimigo ${duel.enemy}`, `${duel.label}: you ${duel.you}, enemy ${duel.enemy}`));
    add(item, 'span', 'result-count', String(duel.you));
    const track = add(item, 'span', 'result-track');
    if (duel.you + duel.enemy === 0) track.classList.add('is-empty');
    add(track, 'span', 'result-fill').style.width = `${(share(duel) * 100).toFixed(1)}%`;
    icon(track, duel.icon, duel.glyph, 'result-knot');
    // The marker rides where the two sides meet, kept clear of the ends.
    (track.lastElementChild as HTMLElement).style.left = `${Math.min(92, Math.max(8, share(duel) * 100)).toFixed(1)}%`;
    add(item, 'span', 'result-count', String(duel.enemy));
    add(item, 'span', 'result-duel-label', duel.label);
  }
}
