export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  parent?: HTMLElement,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (parent) parent.appendChild(node);
  return node;
}

export function clear(node: HTMLElement): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function closest(
  target: EventTarget | null,
  selector: string,
  root: HTMLElement,
): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const found = target.closest(selector) as HTMLElement | null;
  return found && root.contains(found) ? found : null;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Puts a `position: fixed` element at viewport coordinates. Fixed is not always relative to
 * the viewport: inside an ancestor with a transform, a filter or `contain` (Storybook's zoomed
 * canvas, a page's animated panel) it is relative to that ancestor, so the place `left: 0;
 * top: 0` lands on is measured first and taken off. It is measured with an empty probe in the
 * same parent, not the element itself: the element's opening animation (a menu slides in from
 * 3 px higher) moves its box while it runs, which put menus 3 px low once it had ended.
 */
export function placeFixed(node: HTMLElement, left: number, top: number): void {
  node.style.bottom = '';
  const probe = document.createElement('div');
  const ps = probe.style;
  ps.position = 'fixed';
  ps.left = ps.top = '0px';
  ps.width = ps.height = ps.margin = ps.padding = ps.border = '0';
  ps.visibility = 'hidden';
  ps.pointerEvents = 'none';
  (node.parentNode ?? document.body).appendChild(probe);
  const origin = probe.getBoundingClientRect();
  probe.remove();
  node.style.left = `${Math.round(left - origin.left)}px`;
  node.style.top = `${Math.round(top - origin.top)}px`;
}

/**
 * Places a popup `el` that opens from an anchor at `r`, at `left`: under the anchor when it
 * fits, else over it when that fits, else on the roomier side with its height cut to the room
 * there (it scrolls), so it never runs past the screen nor covers the anchor.
 */
export function placePopup(el: HTMLElement, r: DOMRect, left: number, gap = 2): void {
  el.style.maxHeight = '';
  const top = popupTop(r, el.offsetHeight, gap);
  el.style.maxHeight = top.maxHeight === undefined ? '' : `${top.maxHeight}px`;
  placeFixed(el, left, top.top);
}

/** Where `placePopup` puts a popup `height` tall: its top, and its height when cut. */
export function popupTop(r: DOMRect, height: number, gap = 2): { top: number; maxHeight?: number } {
  const vh = window.innerHeight;
  const below = vh - r.bottom - gap - 4;
  const above = r.top - gap - 4;
  if (height <= below) return { top: r.bottom + gap };
  if (height <= above) return { top: r.top - gap - height };
  if (below >= above) return { top: r.bottom + gap, maxHeight: Math.max(0, below) };
  return { top: 4, maxHeight: Math.max(0, above) };
}
