import { tr } from '../i18n';
import type { Team } from '../map/MapGrid';

/** `?lado=vermelho` plays the red side. A multiplayer room will choose it for each player. */
export const wantedSide = (search: string): Team =>
  new URLSearchParams(search).get('lado') === 'vermelho' ? 'red' : 'blue';

export const otherSide = (side: Team): Team => (side === 'blue' ? 'red' : 'blue');

export const SIDE_NAMES: Record<Team, { one: string; many: string; title: string; ai: string }> = {
  blue: { one: 'azul', many: 'azuis', title: tr('Azul', 'Blue'), ai: tr('IA Azul', 'Blue AI') },
  red: { one: 'vermelho', many: 'vermelhos', title: tr('Vermelho', 'Red'), ai: tr('IA Vermelha', 'Red AI') },
};
