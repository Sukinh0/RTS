import { tr } from '../i18n';
/**
 * Visual summary of the current selection: a health bar with numbers, state and stance chips
 * with icons, construction and training bars, and grouped troop icons. It only describes what
 * the match already knows; the plain-text line in the HUD stays for screen readers and tests.
 */

export type StateKey = 'idle' | 'moving' | 'combat' | 'returning' | 'taunted' | 'tower' | 'building' | 'mine' | 'wood' | 'stone';

export interface Chip {
  /** Name of an `--art-*` icon from hudArt.ts; the glyph is the fallback without the pack. */
  icon: string | null;
  glyph: string;
  label: string;
  tone?: 'info' | 'good' | 'warn';
}

export interface Bar {
  icon: string | null;
  glyph: string;
  label: string;
  /** 0..1 */
  ratio: number;
}

export interface Piece { icon: string; label: string; count?: number }

export interface SelectionView {
  hp?: { value: number; max: number };
  chips: Chip[];
  bars: Bar[];
  /** Troops waiting in a production queue, or the kinds in a mixed selection. */
  pieces: Piece[];
  piecesLabel?: string;
}

const STATE_CHIPS: Record<StateKey, Omit<Chip, 'label'> & { label: string }> = {
  idle: { icon: null, glyph: '•', label: tr('Parado', 'Idle') },
  moving: { icon: 'rally', glyph: '➜', label: tr('Movendo', 'Moving') },
  combat: { icon: 'sword', glyph: '⚔', label: tr('Em combate', 'In combat'), tone: 'warn' },
  returning: { icon: 'rally', glyph: '↩', label: tr('Voltando à posição', 'Returning to position') },
  taunted: { icon: 'shield', glyph: '♜', label: tr('Provocado', 'Taunted'), tone: 'warn' },
  tower: { icon: 'rally', glyph: '➜', label: tr('Indo para a torre', 'Heading to the tower') },
  building: { icon: 'hammer', glyph: '⚒', label: tr('Construindo', 'Building'), tone: 'good' },
  mine: { icon: 'gold', glyph: '✦', label: tr('Minerando ouro', 'Mining gold'), tone: 'good' },
  wood: { icon: 'wood', glyph: '❦', label: tr('Coletando madeira', 'Gathering wood'), tone: 'good' },
  stone: { icon: 'stone', glyph: '◆', label: tr('Coletando pedra', 'Gathering stone'), tone: 'good' },
};

export function stateChip(key: StateKey): Chip {
  return { ...STATE_CHIPS[key] };
}

export function stanceChip(name: string | undefined): Chip | null {
  return name ? { icon: 'shield', glyph: '⛉', label: name, tone: 'info' } : null;
}

export function hpTone(value: number, max: number): 'high' | 'mid' | 'low' {
  const ratio = max > 0 ? value / max : 0;
  return ratio > 0.6 ? 'high' : ratio > 0.3 ? 'mid' : 'low';
}

export function ratioOf(value: number, total: number): number {
  return total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
}

/** Identical views produce identical signatures, so the HUD is only rebuilt when something changed. */
export function signature(view: SelectionView): string {
  return JSON.stringify({
    ...view,
    hp: view.hp ? { value: Math.round(view.hp.value), max: view.hp.max } : undefined,
    bars: view.bars.map((bar) => ({ ...bar, ratio: Math.round(bar.ratio * 50) })),
  });
}

function iconNode(icon: string | null, glyph: string, className: string): HTMLSpanElement {
  const node = document.createElement('span');
  node.className = className;
  node.setAttribute('aria-hidden', 'true');
  node.dataset.glyph = glyph;
  if (icon) node.style.setProperty('--art', `var(--art-${icon})`);
  else node.classList.add('no-art');
  return node;
}

/** Draws a view into `container`, replacing what was there. */
export function renderSelectionVisual(container: HTMLElement, view: SelectionView | null): void {
  container.replaceChildren();
  container.hidden = !view;
  if (!view) return;

  if (view.hp) {
    const hp = document.createElement('div');
    hp.className = 'sv-hp';
    hp.dataset.tone = hpTone(view.hp.value, view.hp.max);
    const fill = document.createElement('span');
    fill.className = 'sv-hp-fill';
    fill.style.width = `${Math.round(ratioOf(view.hp.value, view.hp.max) * 100)}%`;
    const text = document.createElement('b');
    text.textContent = `${Math.round(view.hp.value)}/${view.hp.max}`;
    hp.setAttribute('role', 'img');
    hp.setAttribute('aria-label', tr(`Vida ${Math.round(view.hp.value)} de ${view.hp.max}`, `HP ${Math.round(view.hp.value)} of ${view.hp.max}`));
    hp.append(fill, text);
    container.append(hp);
  }

  for (const bar of view.bars) {
    const row = document.createElement('div');
    row.className = 'sv-bar';
    const label = document.createElement('small');
    label.textContent = bar.label;
    const track = document.createElement('span');
    track.className = 'sv-track';
    const fill = document.createElement('span');
    fill.style.width = `${Math.round(bar.ratio * 100)}%`;
    track.append(fill);
    row.append(iconNode(bar.icon, bar.glyph, 'sv-icon'), label, track);
    container.append(row);
  }

  if (view.chips.length > 0) {
    const chips = document.createElement('div');
    chips.className = 'sv-chips';
    for (const chip of view.chips) {
      const node = document.createElement('span');
      node.className = 'sv-chip';
      if (chip.tone) node.dataset.tone = chip.tone;
      const label = document.createElement('span');
      label.textContent = chip.label;
      node.append(iconNode(chip.icon, chip.glyph, 'sv-icon sv-chip-icon'), label);
      chips.append(node);
    }
    container.append(chips);
  }

  if (view.pieces.length > 0) {
    const row = document.createElement('div');
    row.className = 'sv-pieces';
    if (view.piecesLabel) {
      const caption = document.createElement('small');
      caption.textContent = view.piecesLabel;
      row.append(caption);
    }
    for (const piece of view.pieces) {
      const node = document.createElement('span');
      node.className = 'sv-piece';
      node.title = piece.label;
      node.append(iconNode(piece.icon, piece.label.charAt(0), 'sv-icon sv-piece-icon'));
      if (piece.count && piece.count > 1) {
        const count = document.createElement('b');
        count.textContent = `×${piece.count}`;
        node.append(count);
      }
      row.append(node);
    }
    container.append(row);
  }
}
