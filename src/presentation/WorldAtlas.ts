import Phaser from 'phaser';
import { ShelfPacker } from './ShelfPacker';

export interface AtlasItem {
  name: string;
  width: number;
  height: number;
  /** Draws the frame into a context translated so (0, 0) is the frame's top-left. */
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/** One shared texture holding small runtime-drawn sprites, so WebGL can batch them with
 * everything else in a single draw call. Callers keep a vector fallback for when it is missing. */
export class WorldAtlas {
  private readonly frames = new Set<string>();

  private constructor(readonly key: string) {}

  has(name: string): boolean {
    return this.frames.has(name);
  }

  /** Builds and registers the atlas; items that do not fit are left out (has() is false). */
  static build(scene: Phaser.Scene, key: string, items: readonly AtlasItem[], maxSize = 2048): WorldAtlas | null {
    if (typeof document === 'undefined') return null;
    const size = Math.min(maxSize, 2048);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    if (scene.textures.exists(key)) scene.textures.remove(key);
    const packer = new ShelfPacker(size, size);
    const placed: Array<{ item: AtlasItem; x: number; y: number }> = [];
    for (const item of items) {
      const spot = packer.add(item.width, item.height);
      if (!spot) continue;
      ctx.save();
      ctx.translate(spot.x, spot.y);
      item.draw(ctx);
      ctx.restore();
      placed.push({ item, ...spot });
    }
    const texture = scene.textures.addCanvas(key, canvas);
    if (!texture) return null;
    const atlas = new WorldAtlas(key);
    for (const { item, x, y } of placed) {
      texture.add(item.name, 0, x, y, item.width, item.height);
      atlas.frames.add(item.name);
    }
    texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return atlas;
  }
}
