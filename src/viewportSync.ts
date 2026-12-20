import type Phaser from 'phaser';

/**
 * iPhone Safari changes the visible area without a clean resize: toolbars slide in and out,
 * the device turns, a pinch zooms the page. Phaser can be left measuring a half-way size,
 * so the canvas stays at the wrong resolution until a reload. This measures again once the
 * screen settles, and stops the browser from zooming the page itself.
 */
export function installViewportSync(game: Phaser.Game): void {
  const timers: number[] = [];
  const settle = () => {
    for (const id of timers.splice(0)) window.clearTimeout(id);
    // The size is not final on the first event: look again a moment later, and once more later still.
    for (const delay of [0, 120, 400, 1000]) timers.push(window.setTimeout(() => game.scale.refresh(), delay));
  };
  window.addEventListener('resize', settle);
  window.addEventListener('orientationchange', settle);
  window.addEventListener('pageshow', settle);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) settle(); });
  window.visualViewport?.addEventListener('resize', settle);
  // Safari's own pinch-zoom of the page; the game zooms its camera instead.
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(name, (event) => event.preventDefault());
  }
}
