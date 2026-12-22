import type { CellParams, RowData } from '../../types';
import { textOf } from '../texts';

/** Options of the image renderer (also read from the column's `image`). */
export interface ImageOptions<T = RowData> {
  /** Width in pixels. Default: as wide as the height allows (the image's own shape). */
  width?: number;
  /** Height in pixels. Default: the row height less a small margin. */
  height?: number;
  /**
   * `cover` crops to fill the box, `contain` shows it whole.
   * @defaultValue 'cover'
   */
  fit?: 'cover' | 'contain';
  /** Corner radius in pixels. Default: the theme's small radius. */
  radius?: number;
  /** Text for screen readers and the tooltip. Default: the column header. */
  alt?: (p: CellParams<T>) => string;
  /** Image shown when the cell's image does not load; when that fails too, an empty box. */
  fallback?: string;
}

/** Options of the avatar renderer (also read from the column's `avatar`). */
export interface AvatarOptions<T = RowData> {
  /** The picture's address. Default: the cell value's `src`/`avatar` when it is an object. */
  src?: (p: CellParams<T>) => string | undefined;
  /** The person's name, for the initials, the color and the label. Default: the cell value. */
  name?: (p: CellParams<T>) => string;
  /**
   * Diameter in pixels.
   * @defaultValue 24
   */
  size?: number;
  /**
   * The picture's shape: round, or a square with the theme's small radius.
   * @defaultValue 'circle'
   */
  shape?: 'circle' | 'square';
  /**
   * Shows the name after the picture.
   * @defaultValue true
   */
  showName?: boolean;
}

const SVG = 'http://www.w3.org/2000/svg';

/** An empty box with a picture mark, for an image that does not load. */
function fallbackBox<T extends RowData>(p: CellParams<T>, label: string): HTMLElement {
  const box = document.createElement('span');
  box.className = 'gn-image-fallback';
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', textOf(p.api, 'imageBroken', 'Image not available'));
  if (label) box.title = label;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01');
  svg.appendChild(path);
  box.appendChild(svg);
  return box;
}

/** The address in a cell value: text, or an object's `src` / `url`. */
export function srcOf(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object') {
    const v = value as { src?: unknown; url?: unknown };
    const s = v.src ?? v.url;
    return typeof s === 'string' ? s.trim() : '';
  }
  return '';
}

/**
 * A picture from the address in the cell: `renderer: imageRenderer({ height: 28 })`. Loads
 * lazily, fits the row, and shows the fallback (or an empty box) when it does not load.
 * Exports, prints and copies the address.
 */
export function imageRenderer<T extends RowData = RowData>(
  options: ImageOptions<T> = {},
): (p: CellParams<T>) => HTMLElement | null {
  return (p) => {
    const o: ImageOptions<T> = {
      ...options,
      ...((p.column.def as { image?: ImageOptions<T> }).image ?? {}),
    };
    const src = srcOf(p.value);
    if (!src) return null;
    const label = o.alt ? o.alt(p) : p.column.header || '';
    const wrap = document.createElement('span');
    wrap.className = 'gn-image-wrap';
    if (o.width) wrap.style.setProperty('--gn-image-width', `${o.width}px`);
    if (o.height) wrap.style.setProperty('--gn-image-height', `${o.height}px`);
    if (o.radius !== undefined) wrap.style.setProperty('--gn-image-radius', `${o.radius}px`);

    const img = document.createElement('img');
    img.className = `gn-image gn-image-${o.fit ?? 'cover'}`;
    img.setAttribute('loading', 'lazy'); // an attribute: older engines lack the property
    img.setAttribute('decoding', 'async');
    img.alt = label;
    if (label) img.title = label;
    let triedFallback = false;
    img.addEventListener('error', () => {
      if (o.fallback && !triedFallback) {
        triedFallback = true;
        img.src = o.fallback;
        return;
      }
      img.replaceWith(fallbackBox(p, label));
    });
    img.src = src;
    wrap.appendChild(img);
    return wrap;
  };
}

/** Hues of the initials' circles; the CSS mixes them with the theme's background. */
export const AVATAR_PALETTE = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#0ea5e9',
  '#6366f1',
  '#a855f7',
  '#ec4899',
  '#64748b',
] as const;

/** A stable color for a name (FNV-1a hash): the same name always gets the same one. */
export function avatarColor(name: string): string {
  let h = 0x811c9dc5;
  for (const ch of name.trim().toLowerCase()) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}

/** "Ann Lee" → "AL", "ann" → "A", "Nguyễn Văn An" → "NA". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const first = (w: string) => Array.from(w)[0] ?? '';
  const out = words.length > 1 ? first(words[0]) + first(words[words.length - 1]) : first(words[0]);
  return out.toLocaleUpperCase();
}

function defaultName(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'object') {
    const v = value as { name?: unknown; label?: unknown };
    return String(v.name ?? v.label ?? '');
  }
  return String(value);
}

function defaultSrc(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as { src?: unknown; avatar?: unknown; image?: unknown };
  const s = v.src ?? v.avatar ?? v.image;
  return typeof s === 'string' && s ? s : undefined;
}

/**
 * A person's picture, or their initials on a color of their own when there is none (or it does
 * not load), with the name after it: `renderer: avatarRenderer({ src: (p) => p.row.photo })`.
 * Exports, prints and copies the cell value.
 */
export function avatarRenderer<T extends RowData = RowData>(
  options: AvatarOptions<T> = {},
): (p: CellParams<T>) => HTMLElement | null {
  return (p) => {
    const o: AvatarOptions<T> = {
      ...options,
      ...((p.column.def as { avatar?: AvatarOptions<T> }).avatar ?? {}),
    };
    const name = (o.name ? o.name(p) : defaultName(p.value)) ?? '';
    const src = o.src ? o.src(p) : defaultSrc(p.value);
    if (!name && !src) return null;
    const showName = o.showName !== false;

    const wrap = document.createElement('span');
    wrap.className = 'gn-avatar-cell';
    const avatar = document.createElement('span');
    avatar.className = `gn-avatar gn-avatar-${o.shape ?? 'circle'}`;
    if (o.size) avatar.style.setProperty('--gn-avatar-size', `${o.size}px`);
    avatar.style.setProperty('--gn-avatar-color', avatarColor(name || src || ''));
    if (showName && name) avatar.setAttribute('aria-hidden', 'true');
    else {
      avatar.setAttribute('role', 'img');
      avatar.setAttribute('aria-label', name || textOf(p.api, 'avatarLabel', 'Avatar'));
      if (name) avatar.title = name;
    }
    const initials = document.createElement('span');
    initials.className = 'gn-avatar-initials';
    initials.textContent = initialsOf(name);
    avatar.appendChild(initials);

    // the initials show until the picture has loaded; a picture that fails is dropped
    if (src) {
      const img = document.createElement('img');
      img.className = 'gn-avatar-image';
      img.alt = '';
      img.setAttribute('loading', 'lazy'); // an attribute: older engines lack the property
      img.setAttribute('decoding', 'async');
      img.addEventListener('load', () => avatar.classList.add('gn-avatar-loaded'));
      img.addEventListener('error', () => {
        img.remove();
        avatar.classList.remove('gn-avatar-loaded');
      });
      img.src = src;
      avatar.appendChild(img);
    }
    wrap.appendChild(avatar);
    if (showName && name) {
      const text = document.createElement('span');
      text.className = 'gn-avatar-name';
      text.textContent = name;
      wrap.appendChild(text);
    }
    return wrap;
  };
}
