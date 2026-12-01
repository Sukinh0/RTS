import type Phaser from 'phaser';

const SPIRIT = 0xc9a6ff;
const SPIRIT_LIGHT = 0xefe2ff;
const HEAL = 0x9ff5c8;
/** Spacing, in world pixels, between the spirit flames along the edge. */
const FLAME_EVERY = 46;

export function flameCount(radius: number): number {
  return Math.max(6, Math.round((Math.PI * 2 * radius) / FLAME_EVERY));
}

/**
 * Um círculo de santuário Tengui: borda violeta com chamas espirituais que giram devagar. A cada
 * pulso uma onda verde, a cor da cura, corre do centro à borda com pequenas cruzes subindo.
 * `age` é o tempo em segundos desde o último pulso; o relógio é o da partida, então pausa junto.
 */
export function drawSanctuary(
  graphics: Phaser.GameObjects.Graphics,
  x: number, y: number, radius: number, seconds: number, age: number,
): void {
  graphics.fillStyle(SPIRIT, 0.06).fillCircle(x, y, radius);
  graphics.lineStyle(5, SPIRIT, 0.12).strokeCircle(x, y, radius - 2);
  graphics.lineStyle(1.2, SPIRIT, 0.75).strokeCircle(x, y, radius);
  const count = flameCount(radius);
  const turn = (seconds * 9) / radius;
  for (let i = 0; i < count; i += 1) {
    const angle = turn + (i / count) * Math.PI * 2;
    const fx = x + Math.cos(angle) * radius;
    const fy = y + Math.sin(angle) * radius;
    const flicker = 1 + Math.sin(seconds * 5 + i * 2.1) * 0.2;
    graphics.fillStyle(SPIRIT, 0.85).fillCircle(fx, fy, 2.2);
    graphics.fillTriangle(fx - 2, fy - 0.8, fx + 2, fy - 0.8, fx, fy - 6 * flicker);
    graphics.fillStyle(SPIRIT_LIGHT, 0.95).fillCircle(fx, fy, 1);
  }
  if (age >= 1) return;
  const fade = 1 - age;
  graphics.lineStyle(3, HEAL, 0.75 * fade).strokeCircle(x, y, Math.max(2, radius * age));
  graphics.fillStyle(HEAL, fade);
  for (let i = 0; i < 10; i += 1) {
    // A fixed spiral spreads the crosses over the whole circle without randomness.
    const angle = i * 2.4;
    const reach = radius * 0.85 * Math.sqrt((i + 1) / 10);
    const cx = x + Math.cos(angle) * reach;
    const cy = y + Math.sin(angle) * reach - age * 10;
    graphics.fillRect(cx - 3, cy - 1, 6, 2).fillRect(cx - 1, cy - 3, 2, 6);
  }
}
