/** Simple shelf (row) packer. Frames are padded so linear sampling never bleeds. */
export class ShelfPacker {
  private x = 0;
  private y = 0;
  private rowHeight = 0;

  constructor(readonly width: number, readonly height: number, readonly padding = 2) {}

  /** Reserves a w×h frame; returns its top-left corner or null when the page is full. */
  add(w: number, h: number): { x: number; y: number } | null {
    if (w > this.width || h > this.height) return null;
    if (this.x + w > this.width) {
      this.y += this.rowHeight + this.padding;
      this.x = 0;
      this.rowHeight = 0;
    }
    if (this.y + h > this.height) return null;
    const spot = { x: this.x, y: this.y };
    this.x += w + this.padding;
    this.rowHeight = Math.max(this.rowHeight, h);
    return spot;
  }
}
