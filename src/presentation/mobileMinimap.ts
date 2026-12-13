/**
 * On phones the minimap is a thumbnail: a first tap opens it large, a tap on the large
 * one takes the camera there and closes it.
 */
export function mountMinimapZoom(section: HTMLElement): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  const shade = document.createElement('div');
  shade.id = 'minimap-shade';
  shade.hidden = true;
  document.body.append(shade);
  const setOpen = (open: boolean) => {
    section.classList.toggle('minimap-open', open);
    shade.hidden = !open;
  };
  // Capture runs before the canvas's own handler, so the opening tap does not move the camera.
  section.addEventListener('pointerdown', (event) => {
    if (section.classList.contains('minimap-open')) return;
    event.stopPropagation();
    event.preventDefault();
    setOpen(true);
  }, { capture: true, signal });
  // The canvas captures the pointer while dragging, so the release still arrives here.
  let navigating = false;
  section.addEventListener('pointerdown', () => { navigating = section.classList.contains('minimap-open'); }, { signal });
  section.addEventListener('pointerup', () => {
    if (navigating) setOpen(false);
    navigating = false;
  }, { signal });
  shade.addEventListener('pointerdown', () => setOpen(false), { signal });
  return () => {
    listeners.abort();
    setOpen(false);
    shade.remove();
  };
}
