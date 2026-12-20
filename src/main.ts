import { installViewportSync } from './viewportSync';
import Phaser from 'phaser';
import { MapScene } from './presentation/MapScene';
import { VisualCalibrationScene } from './presentation/VisualCalibrationScene';
import { applyUiArtVariables } from './presentation/uiArt';
import { applyHudArt } from './presentation/hudArt';
import { translateStaticPage } from './presentation/staticText';
import { installPwa } from './pwa';
import { frameCapPolicy } from './presentation/frameGovernor';
import './style.css';

declare const __TINY_SWORDS_INSTALLED__: boolean;

if (__TINY_SWORDS_INSTALLED__) {
  applyUiArtVariables(document.documentElement.style, import.meta.env.BASE_URL);
  void applyHudArt(document.documentElement, import.meta.env.BASE_URL);
}

translateStaticPage();
installPwa();

const params = new URLSearchParams(window.location.search);
const fxDebug = params.has('fxdebug');
const visualDebug = params.has('visualdebug') && !fxDebug;
const unitVisualDebug = visualDebug && !params.has('assets');
const initialScene = visualDebug
  ? VisualCalibrationScene
  : MapScene;

const capPolicy = frameCapPolicy(window.location.search, window.matchMedia?.('(pointer: coarse)').matches ?? false);

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: unitVisualDebug ? 1440 : 960,
  height: unitVisualDebug ? 810 : visualDebug ? 900 : 600,
  scene: [initialScene],
  // The limiter is always on; MapScene retunes it at runtime (see FrameGovernor).
  fps: { limit: capPolicy.activeFps },
  // Prefer the efficient GPU on dual-GPU laptops; the game is 2D and light.
  render: { powerPreference: 'low-power' },
  scale: { mode: visualDebug ? Phaser.Scale.FIT : Phaser.Scale.RESIZE, parent: 'game', autoCenter: Phaser.Scale.CENTER_BOTH },
});
installViewportSync(game);
