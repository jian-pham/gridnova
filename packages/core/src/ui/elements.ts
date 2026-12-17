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
 * top: 0` lands on is measured first and taken off.
 */
export function placeFixed(node: HTMLElement, left: number, top: number): void {
  node.style.left = '0px';
  node.style.top = '0px';
  node.style.bottom = '';
  const origin = node.getBoundingClientRect();
  const marginLeft = parseFloat(getComputedStyle(node).marginLeft) || 0;
  const marginTop = parseFloat(getComputedStyle(node).marginTop) || 0;
  node.style.left = `${Math.round(left - (origin.left - marginLeft))}px`;
  node.style.top = `${Math.round(top - (origin.top - marginTop))}px`;
}
