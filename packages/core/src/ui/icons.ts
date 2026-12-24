import type { GridCore } from '../core/GridCore';
import type { GridIconName, IconSpec } from '../types';

/** CSS variables behind the built-in mask icons in gridnova.css. */
export const ICON_VARS: Record<GridIconName, string> = {
  sort: '--gn-icon-arrow',
  sortDesc: '--gn-icon-arrow-desc',
  toggle: '--gn-icon-chevron',
  check: '--gn-icon-check',
  indeterminate: '--gn-icon-minus',
  empty: '--gn-icon-empty',
  filter: '--gn-icon-filter',
  required: '--gn-icon-required',
};

/**
 * Plain SVG is drawn as a CSS mask, so it takes the text color like the built-in icons.
 * Anything else (icon fonts, colored images, rendered components) is put in the DOM as is.
 */
export function isMaskIcon(spec: IconSpec): boolean {
  if (typeof spec === 'string') return /^\s*<svg[\s>]/i.test(spec);
  return (
    typeof Element !== 'undefined' &&
    spec instanceof Element &&
    spec.tagName.toLowerCase() === 'svg'
  );
}

/** SVG markup or element → a CSS url() for the icon masks. */
export function iconUrl(icon: string | Element): string {
  let svg = typeof icon === 'string' ? icon.trim() : icon.outerHTML;
  if (!svg.includes('xmlns=')) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/**
 * Puts the icon in `host` when it must be drawn in the DOM (not as a mask) and marks the
 * host so its built-in pseudo-element icon is hidden. Returns false when there is nothing to add.
 */
export function addIcon<T>(g: GridCore<T>, host: HTMLElement, name: GridIconName): boolean {
  const spec = g.opts.icons?.[name];
  if (!spec || isMaskIcon(spec)) return false;
  const icon = document.createElement('span');
  icon.className = `gn-icon gn-icon-${name}`;
  if (typeof spec === 'function') icon.appendChild(spec());
  else if (typeof spec === 'string') icon.innerHTML = spec;
  else icon.appendChild(spec.cloneNode(true));
  host.classList.add('gn-has-icon', `gn-has-icon-${name}`);
  host.appendChild(icon);
  return true;
}

/** The mark of a required column, in its header and its row form label: `*` or `icons.required`. */
export function addRequiredMark<T>(g: GridCore<T>, parent: HTMLElement): void {
  const mark = document.createElement('span');
  mark.className = 'gn-required';
  if (!g.opts.icons?.required) mark.textContent = '*';
  else if (!addIcon(g, mark, 'required')) mark.classList.add('gn-required-mask');
  parent.appendChild(mark);
}
