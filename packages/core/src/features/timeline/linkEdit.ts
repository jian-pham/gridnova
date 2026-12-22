// Adding and removing the timeline's links: drawn from a bar's connector to the task that
// waits for it, or removed from the menu of an arrow. Both write the waiting row's
// `dependsOn` through its column, so they are edits like any other (undo, change tracking,
// the edit guards).
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { RowNode, TimelineOptions } from '../../types';
import { getPath, isBlank } from '../../utils/value';
import { linkText, parseLinks, predecessorIds, writable, type LinkSpec } from './fields';

const SVG = 'http://www.w3.org/2000/svg';
/** Pixels the pointer may move and still count as a click (then a second click picks). */
const SLOP = 4;

/** Whether links into this row can be added or removed: its `dependsOn` can be written. */
export function canLinkTo<T>(g: GridCore<T>, col: Column<T>, node: RowNode<T>): boolean {
  const o = col.def.timeline;
  if (!o?.dependsOn || col.def.editable === false || node.group || node.total) return false;
  return writable(g, node, o.dependsOn);
}

/** Whether `node` waits for `target`, itself or through the tasks it waits for. */
function waitsFor<T>(
  g: GridCore<T>,
  o: TimelineOptions<T>,
  node: RowNode<T>,
  target: RowNode<T>,
): boolean {
  const seen = new Set<RowNode<T>>();
  const stack = [node];
  while (stack.length) {
    const n = stack.pop()!;
    if (n === target) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const id of predecessorIds(getPath(n.data, o.dependsOn!))) {
      const next = g.rows.get(id);
      if (next) stack.push(next);
    }
  }
  return false;
}

/**
 * Makes `to` wait for `from`. Refused (false) for the row itself, a link that is there, one
 * that would close a loop (`from` already waits for `to`), or a row that cannot be written.
 */
export function addLink<T>(
  g: GridCore<T>,
  col: Column<T>,
  from: RowNode<T>,
  to: RowNode<T>,
): boolean {
  const o = col.def.timeline!;
  if (from === to || !canLinkTo(g, col, to)) return false;
  const links = parseLinks(getPath(to.data, o.dependsOn!));
  if (links.some((l) => l.id === from.id) || waitsFor(g, o, from, to)) return false;
  write(g, o, to, links, from.id);
  return true;
}

/** `to` no longer waits for `from`. */
export function removeLink<T>(
  g: GridCore<T>,
  col: Column<T>,
  from: RowNode<T>,
  to: RowNode<T>,
): boolean {
  const o = col.def.timeline!;
  if (!canLinkTo(g, col, to)) return false;
  const links = parseLinks(getPath(to.data, o.dependsOn!));
  if (!links.some((l) => l.id === from.id)) return false;
  write(
    g,
    o,
    to,
    links.filter((l) => l.id !== from.id),
  );
  return true;
}

/**
 * Writes a row's links, the ones kept as they were (type and lag too) and `add` as a new
 * finish to start, in the form the field holds them: the row's own value, else the first other
 * row's that has one. An array keeps its entries and adds a number for an id that is one
 * (when its items are numbers, or it has none); text is written as `'3, 7SS+2'`; with
 * nothing to go by, text.
 */
function write<T>(
  g: GridCore<T>,
  o: TimelineOptions<T>,
  node: RowNode<T>,
  kept: LinkSpec[],
  add?: string,
): void {
  const field = o.dependsOn!;
  let like = getPath(node.data, field);
  if (isBlank(like) || (Array.isArray(like) && !like.length)) {
    for (const n of g.rows.allNodes()) {
      const v = getPath(n.data, field);
      if (!isBlank(v) && !(Array.isArray(v) && !v.length)) {
        like = v;
        break;
      }
    }
  }
  let value: unknown;
  if (Array.isArray(like)) {
    const numbers = like.every((v) => typeof v === 'number');
    value = kept.map((l) => l.raw);
    if (add !== undefined)
      (value as unknown[]).push(numbers && /^-?\d+(\.\d+)?$/.test(add) ? Number(add) : add);
  } else {
    const parts = kept.map((l) => (typeof l.raw === 'string' ? l.raw.trim() : linkText(l)));
    if (add !== undefined) parts.push(add);
    value = parts.join(', ');
  }
  g.data.updateRow(node.id, { [field]: value } as Partial<T>);
}

/** The row of the bar under a pointer event, in this grid. */
function rowAt<T>(g: GridCore<T>, e: MouseEvent): RowNode<T> | undefined {
  const hit =
    (typeof document.elementFromPoint === 'function'
      ? document.elementFromPoint(e.clientX, e.clientY)
      : null) ?? (e.target as Element | null);
  const bar = hit?.closest?.('.gn-timeline-bar');
  if (!bar || !g.owns(bar) || bar.classList.contains('gn-timeline-summary')) return undefined;
  const id = bar.closest<HTMLElement>('.gn-row')?.dataset.rowId;
  return id === undefined ? undefined : g.rows.get(id);
}

/**
 * Follows a press on a bar's connector: a line runs from it to the pointer, and letting go on
 * another bar makes that task wait for this one. A click without a drag starts the same line,
 * and the next click picks the task (a single pointer, no drag: WCAG 2.5.7). Escape, or a
 * press anywhere else, leaves the links as they were.
 */
export function startLink<T>(
  g: GridCore<T>,
  col: Column<T>,
  from: RowNode<T>,
  connector: HTMLElement,
  e: PointerEvent,
): void {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const root = g.root;
  const box = root.getBoundingClientRect();
  const c = connector.getBoundingClientRect();
  const x0 = c.left + c.width / 2 - box.left;
  const y0 = c.top + c.height / 2 - box.top;
  const start = { x: e.clientX, y: e.clientY };
  let picking = false;
  let target: Element | null = null;

  const layer = document.createElementNS(SVG, 'svg');
  layer.setAttribute('class', 'gn-timeline-linking');
  layer.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(SVG, 'line');
  line.setAttribute('x1', String(x0));
  line.setAttribute('y1', String(y0));
  line.setAttribute('x2', String(x0));
  line.setAttribute('y2', String(y0));
  layer.appendChild(line);
  root.appendChild(layer);
  root.classList.add('gn-timeline-linking-on');

  /** Marks the bar the line would link to, when it may. */
  const mark = (ev: MouseEvent) => {
    const to = rowAt(g, ev);
    const bar =
      to && to !== from && canLinkTo(g, col, to)
        ? ((
            (document.elementFromPoint?.(ev.clientX, ev.clientY) ?? ev.target) as Element | null
          )?.closest?.('.gn-timeline-bar') ?? null)
        : null;
    if (bar === target) return;
    target?.classList.remove('gn-timeline-link-target');
    target = bar;
    target?.classList.add('gn-timeline-link-target');
  };
  const move = (ev: PointerEvent) => {
    line.setAttribute('x2', String(ev.clientX - box.left));
    line.setAttribute('y2', String(ev.clientY - box.top));
    mark(ev);
  };
  const end = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointerdown', pick, true);
    document.removeEventListener('keydown', key, true);
    target?.classList.remove('gn-timeline-link-target');
    layer.remove();
    root.classList.remove('gn-timeline-linking-on');
  };
  const finish = (ev: MouseEvent) => {
    const to = rowAt(g, ev);
    end();
    if (to && to !== from) addLink(g, col, from, to);
  };
  const up = (ev: PointerEvent) => {
    const still = Math.hypot(ev.clientX - start.x, ev.clientY - start.y) <= SLOP;
    if (still && !picking) {
      // a click on the connector: the next press picks the task
      picking = true;
      document.removeEventListener('pointerup', up);
      document.addEventListener('pointerdown', pick, true);
      return;
    }
    finish(ev);
  };
  const pick = (ev: PointerEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    finish(ev);
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    end();
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('keydown', key, true);
}
