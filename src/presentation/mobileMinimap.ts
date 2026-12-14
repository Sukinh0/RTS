/**
 * The minimap is a thumbnail: a first click (or tap) opens it large, a click on the large one
 * takes the camera there and closes it. On a computer, M also opens and closes it, Esc closes
 * it, and Shift+click on the thumbnail still jumps the camera without opening it.
 */
export interface MinimapZoomOptions {
  /** A phone held sideways: the thumbnail itself grows, in place, with no keys. */
  phone?: boolean;
}

export function mountMinimapZoom(section: HTMLElement, options: MinimapZoomOptions = {}): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  const phone = options.phone ?? true;
  const shade = document.createElement('div');
  shade.id = 'minimap-shade';
  shade.hidden = true;
  document.body.append(shade);
  const isOpen = () => section.classList.contains('minimap-open');
  const setOpen = (open: boolean) => {
    if (!phone) {
      // The large map leaves the dock, so the thumbnail's place is kept to stop the dock jumping.
      if (open) {
        const box = section.getBoundingClientRect();
        section.style.width = `${box.width}px`;
        section.style.height = `${box.height}px`;
      } else {
        section.style.width = '';
        section.style.height = '';
      }
    }
    section.classList.toggle('minimap-open', open);
    shade.hidden = !open;
  };
  // Capture runs before the canvas's own handler, so the opening tap does not move the camera.
  section.addEventListener('pointerdown', (event) => {
    if (isOpen()) return;
    if (!phone && event.shiftKey) return;
    event.stopPropagation();
    event.preventDefault();
    setOpen(true);
  }, { capture: true, signal });
  // The canvas captures the pointer while dragging, so the release still arrives here.
  let navigating = false;
  section.addEventListener('pointerdown', () => { navigating = isOpen(); }, { signal });
  section.addEventListener('pointerup', () => {
    if (navigating) setOpen(false);
    navigating = false;
  }, { signal });
  shade.addEventListener('pointerdown', () => setOpen(false), { signal });
  if (!phone) {
    // Window capture runs before the game's own key handlers, so Esc closes the map first.
    window.addEventListener('keydown', (event) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.key === 'Escape' && isOpen()) {
        event.stopImmediatePropagation();
        event.preventDefault();
        setOpen(false);
      } else if ((event.key === 'm' || event.key === 'M') && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat) {
        event.stopImmediatePropagation();
        setOpen(!isOpen());
      }
    }, { capture: true, signal });
  }
  return () => {
    listeners.abort();
    setOpen(false);
    shade.remove();
  };
}
