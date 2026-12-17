/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CellParams, CellRendererResult, RowData, SelectOption } from '../../types';
import type { Column } from '../../model/ColumnModel';
import type { GridApi } from '../../api/Grid';
import { textOf } from '../texts';

/** Options of `tagsRenderer`. */
export interface TagsRendererOptions {
  /** Most chips drawn; the rest show as one "+N" chip. Default: all (the cell clips them). */
  max?: number;
  /** Colours by value, over the option's own `color` and the theme palette. */
  colors?: Record<string, string>;
}

/** An option that may carry its own chip colour: `{ value, label, color }`. */
export interface TagOption extends SelectOption {
  color?: string;
}

/** Slots of the theme palette (`gn-tag-c0` … in the CSS). */
const PALETTE_SIZE = 8;

const blank = (v: unknown) => v === null || v === undefined || v === '';

/**
 * The values of a multi-value cell: an array as is, a comma-separated text split (each part
 * named by an option's label or value, else kept as text), any other value as a list of one.
 */
export function tagValues<T = RowData>(value: unknown, column: Column<T>, row?: T): any[] {
  if (blank(value)) return [];
  if (Array.isArray(value)) return value.filter((v) => !blank(v));
  if (typeof value !== 'string') return [value];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => column.optionFromText(s, row)?.value ?? s);
}

/** A palette slot for a value: the same value gets the same colour in every cell. */
export function tagSlot(value: unknown): number {
  const s = String(value);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) % PALETTE_SIZE;
}

/**
 * A chip for one value: its label, coloured by `colors[value]`, else the option's `color`,
 * else a slot of the theme palette.
 */
export function createTag<T = RowData>(
  value: unknown,
  column: Column<T>,
  row: T | undefined,
  colors?: Record<string, string>,
): HTMLElement {
  const tag = document.createElement('span');
  tag.className = `gn-tag gn-tag-c${tagSlot(value)}`;
  const text = document.createElement('span');
  text.className = 'gn-tag-text';
  text.textContent = column.labelOf(value, row);
  tag.appendChild(text);
  const option = column.optionsFor(row).find((o) => o.value === value) as TagOption | undefined;
  const color = colors?.[String(value)] ?? option?.color;
  if (color) tag.style.setProperty('--gn-tag-color', color);
  return tag;
}

/** The "+N" chip of values past `max`. */
export function moreTag(api: GridApi<any> | undefined, count: number): HTMLElement {
  const more = document.createElement('span');
  more.className = 'gn-tag gn-tag-more';
  more.textContent = textOf(api, 'tagsMore', '+{count}', { count });
  return more;
}

/**
 * A cell renderer that draws each value of an array (or a comma-separated text, or a single
 * value) as a chip with the option's label; past `max` values one "+N" chip stands for the
 * rest. The cell's title lists them all.
 *
 * ```ts
 * { field: 'tags', options: ['red', 'green'], renderer: tagsRenderer({ max: 3 }) }
 * ```
 */
export function tagsRenderer<T = RowData>(
  options: TagsRendererOptions = {},
): (params: CellParams<T>) => CellRendererResult {
  const { max, colors } = options;
  return (p) => {
    const values = tagValues(p.value, p.column, p.row);
    if (!values.length) return null;
    const wrap = document.createElement('span');
    wrap.className = 'gn-tags';
    const shown = max !== undefined && max >= 0 && values.length > max ? max : values.length;
    for (const v of values.slice(0, shown)) wrap.appendChild(createTag(v, p.column, p.row, colors));
    if (shown < values.length) wrap.appendChild(moreTag(p.api, values.length - shown));
    // the chips may be cut by the cell: the title names them all
    wrap.title = values.map((v) => p.column.labelOf(v, p.row)).join(', ');
    return wrap;
  };
}
