import type { RowNode, CellRange, CellStyle } from '../types';
import type { GridCore } from '../core/GridCore';
import { PANES, type Pane, type PaneSet } from './Frame';
import { appendContent, applyStyle, cellContent, createCell } from './CellView';
import type { Mounted, PendingMount } from './mounts';
import { closest, el } from './elements';
import { isBlank, isSame } from '../utils/value';
import { rowSpanRuns } from '../model/rowspan';

let focusSeq = 0;

/** How long rows take to slide to their new place (`animateRows`). */
const ROW_ANIMATION_MS = 300;

/** True when the user asked the system for less motion. */
function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Sets an attribute only when it changes (null removes it): paint runs on every move. */
function setAria(target: HTMLElement | null | undefined, name: string, value: string | null): void {
  if (!target) return;
  if (value === null) {
    if (target.hasAttribute(name)) target.removeAttribute(name);
  } else if (target.getAttribute(name) !== value) target.setAttribute(name, value);
}

function* range(from: number, to: number): Generator<number> {
  for (let i = from; i < to; i++) yield i;
}

/** DOM for one rendered row: a row element per pane, and its cells by display column index. */
interface RowView<T> {
  node: RowNode<T>;
  /** Column spans of the row (`column.colSpan`), or null when no cell spans. */
  spans: ColSpans | null;
  version: number;
  rows: Record<Pane, HTMLElement | null>;
  cells: Map<number, HTMLElement>;
  /** Classes the row's data gave its elements (state, `rowClass`), to change them in place. */
  dataClass: string[];
  /** What `rowStyle` gave the row's elements, to change it in place. */
  style?: CellStyle;
}

/** True when two `rowStyle` results set the same properties to the same values. */
function sameStyle(a: CellStyle | undefined, b: CellStyle | undefined): boolean {
  if (a === b) return true;
  const ka = a ? Object.keys(a) : [];
  const kb = b ? Object.keys(b) : [];
  if (ka.length !== kb.length) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const k of ka) if (x[k] !== y[k]) return false;
  return true;
}

/** True when two merge-run maps put the same cells together. */
function sameRuns(a: Map<number, MergeRuns>, b: Map<number, MergeRuns>): boolean {
  if (a.size !== b.size) return false;
  for (const [ci, x] of a) {
    const y = b.get(ci);
    if (!y || !!x.span !== !!y.span || x.start.length !== y.start.length) return false;
    for (let i = 0; i < x.start.length; i++)
      if (x.start[i] !== y.start[i] || x.end[i] !== y.end[i]) return false;
  }
  return true;
}

/**
 * Deep equality of a drawn node and a fresh one, where `keep` maps a fresh placeholder of
 * mounted content to the element on the page that already shows it.
 */
function sameNode(a: Node, b: Node, keep: Map<Node, Node>): boolean {
  if (keep.get(b) === a) return true;
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return false;
  if (a.nodeType !== 1) return a.nodeValue === b.nodeValue;
  const x = a as Element;
  const y = b as Element;
  const names = x.getAttributeNames();
  if (names.length !== y.getAttributeNames().length) return false;
  for (const n of names) if (x.getAttribute(n) !== y.getAttribute(n)) return false;
  const ca = a.childNodes;
  const cb = b.childNodes;
  if (ca.length !== cb.length) return false;
  for (let i = 0; i < ca.length; i++) if (!sameNode(ca[i], cb[i], keep)) return false;
  return true;
}

/** True when two rows' column spans are the same. */
function sameSpans(a: ColSpans | null, b: ColSpans | null): boolean {
  if (!a || !b) return a === b;
  if (a.start.length !== b.start.length) return false;
  for (let i = 0; i < a.start.length; i++)
    if (a.start[i] !== b.start[i] || a.end[i] !== b.end[i]) return false;
  return true;
}

/** Attributes `paint` keeps on cells by itself: an update in place leaves them to it. */
const PAINTED = new Set(['class', 'style', 'id', 'aria-selected']);

/**
 * Makes a drawn cell show what a freshly drawn one shows, keeping the element: classes,
 * attributes, inline styles (through the CSSOM, which a strict CSP allows) and content. A
 * flash that is running keeps its start, so writing the cell again does not jump it ahead.
 */
function morph(cell: HTMLElement, fresh: HTMLElement, keep?: Map<Node, Node>): boolean {
  const flashing =
    cell.classList.contains('gn-cell-flash') && fresh.classList.contains('gn-cell-flash')
      ? cell.style.getPropertyValue('--gn-flash-delay')
      : '';
  if (cell.className !== fresh.className) cell.className = fresh.className;
  for (const name of cell.getAttributeNames())
    if (!PAINTED.has(name) && !fresh.hasAttribute(name)) cell.removeAttribute(name);
  for (const name of fresh.getAttributeNames()) {
    if (PAINTED.has(name)) continue;
    const value = fresh.getAttribute(name)!;
    if (cell.getAttribute(name) !== value) cell.setAttribute(name, value);
  }
  if (cell.style.cssText !== fresh.style.cssText) cell.style.cssText = fresh.style.cssText;
  if (flashing) cell.style.setProperty('--gn-flash-delay', flashing);
  const a = cell.childNodes;
  const b = fresh.childNodes;
  let same = a.length === b.length;
  for (let i = 0; same && i < a.length; i++)
    same = keep?.size ? sameNode(a[i], b[i], keep) : a[i].isEqualNode(b[i]);
  if (same) return false;
  if (!keep?.size) {
    cell.replaceChildren(...b);
    return true;
  }
  // mounted content that took the new value stays: its element moves into the new content
  const active = document.activeElement as HTMLElement | null;
  for (const [placeholder, host] of keep) (placeholder as ChildNode).replaceWith(host);
  cell.replaceChildren(...b);
  if (active && active !== document.activeElement && cell.contains(active))
    active.focus({ preventScroll: true });
  return true;
}

export interface CellHit {
  rowIndex: number;
  colIndex: number;
  cell: HTMLElement;
}

/** For each display column of a row: the first and last column of the cell that shows it. */
interface ColSpans {
  start: Int32Array;
  end: Int32Array;
}

/**
 * Vertical cell merges of one column: for each display row, the first and last row of its run.
 * `span` marks the runs of `column.rowSpan`: real cells over several rows, not drawn merges.
 */
interface MergeRuns {
  start: Int32Array;
  end: Int32Array;
  span?: boolean;
}

/**
 * Virtualized rows. Only rows (and center columns) in view exist in the DOM;
 * rows that scroll out are removed and new ones are created.
 */
export class BodyView<T> {
  private rendered = new Map<number, RowView<T>>();
  /** Bumped when every rendered row must be rebuilt (data changed). */
  private version = 0;
  /** Merge runs by display column index, for the current rows and data. */
  private merges: {
    display: unknown;
    columns: unknown;
    version: number;
    user: number;
    runs: Map<number, MergeRuns>;
  } | null = null;
  /**
   * Row drawn as hovered. Each pane has its own row element, so CSS :hover alone can't span
   * them. It is the row under the mouse, except while a cell range is selected (the tint would
   * read as a second selection) and after a key moved the focus (the tint would read as the
   * focused row, left behind where the mouse rests); see syncHover.
   */
  private hoverIndex = -1;
  /** Row under the mouse (-1: none). */
  private mouseRow = -1;
  /** Set by a navigation key, cleared when the mouse really moves. */
  private hoverPaused = false;

  constructor(private readonly g: GridCore<T>) {}

  /** Marks all rendered rows stale. */
  invalidate(): void {
    this.version++;
  }

  /**
   * Rebuilds only the rendered rows of these nodes (plus group and tree-parent rows,
   * whose totals may change). Much cheaper than `invalidate()` after an edit.
   */
  refreshNodes(nodes: Iterable<RowNode<T>>): void {
    if (this.mergeRuns().size) {
      // a changed value can join or split merged cells around it: rebuild every row
      this.invalidate();
      this.render();
      return;
    }
    const set = new Set(nodes);
    for (const [idx, view] of this.rendered) {
      const n = view.node;
      if (set.has(n) || n.group || n.children?.length) this.removeRow(idx);
    }
    this.render();
  }

  /**
   * Draws the rendered rows of these nodes (or every rendered row), and the group and
   * tree-parent rows whose totals may have moved, again where they stand: each cell is drawn
   * afresh and written into the element on the page, only where it differs. The elements
   * stay, so a double click across a live update still lands on one cell. Merged cells stay
   * in place while the merges stay as they were (else every row is built again); `rowStyle`
   * is written in place; `autoHeight` rows are measured again when a cell's content changed;
   * mounted content (framework components) is offered the new content first (`update`).
   */
  updateNodes(nodes: Iterable<RowNode<T>> | 'all'): void {
    const { g } = this;
    const before = this.merges;
    const runs = this.mergeRuns();
    if (
      runs.size &&
      (!before || before.columns !== g.columns.displayed || !sameRuns(before.runs, runs))
    ) {
      // a changed value joined or split merged cells: every row is built again
      this.invalidate();
      this.render();
      return;
    }
    const auto = g.heights.auto;
    const toMeasure = new Set<RowView<T>>();
    const set = nodes === 'all' ? null : new Set(nodes);
    const open = g.editing.current;
    const rowEdit = g.editing.rowSession;
    const cols = g.columns.displayed;
    for (const [idx, view] of [...this.rendered]) {
      const n = view.node;
      // a row that is no longer at its place is built again by render()
      if (n !== g.display.rows[idx] || view.version !== this.version) continue;
      if (set && !set.has(n) && !n.group && !n.children?.length) continue;
      if (rowEdit?.node === n) continue;
      if (!sameSpans(view.spans, this.colSpans(idx))) {
        this.removeRow(idx);
        continue;
      }
      const dataClass = this.dataClass(n);
      if (dataClass.join(' ') !== view.dataClass.join(' ')) {
        for (const p of PANES) {
          const row = view.rows[p];
          if (!row) continue;
          if (view.dataClass.length) row.classList.remove(...view.dataClass);
          if (dataClass.length) row.classList.add(...dataClass);
        }
        view.dataClass = dataClass;
      }
      if (g.opts.rowStyle || view.style) this.restyle(view, idx);
      for (const [ci, cell] of view.cells) {
        if (open && open.node === n && open.colIndex === ci) continue;
        const changed = this.updateCell(view, idx, ci, cell);
        if (changed && auto && cols[ci].def.autoHeight) toMeasure.add(view);
      }
    }
    // only rows whose measured cells show something else: a height follows its text
    if (toMeasure.size) this.measure(toMeasure);
    this.render();
  }

  /**
   * True when rows that moved can keep their elements (`moveRows`): no merged cells (their
   * runs follow the rows), no `autoHeight` (heights are measured on built rows), no frozen
   * rows (they live in their own band) and no row in full-row editing.
   */
  get canMove(): boolean {
    const { g } = this;
    return (
      !this.mergeRuns().size && !g.heights.auto && !g.sheetSvc.frozenRows && !g.editing.rowSession
    );
  }

  /** Rows kept by `moveRows` at a new place: `animateRows` slides them there. */
  private moved: Array<[number, RowView<T>]> = [];

  /**
   * After the rows were worked out again and some moved (a push into a sorted column): a
   * rendered row whose node is still in view keeps its elements, put at its new place (its
   * position, index attributes and classes, every cell drawn afresh into its element, so
   * mounted framework content is offered the new value); a row that stays at its place is
   * updated as `updateNodes` does. Rows leaving the view are removed and `render` builds the
   * ones coming in. Call only when `canMove`.
   */
  moveRows(nodes: Iterable<RowNode<T>> | 'all'): void {
    const { g } = this;
    const rows = g.display.rows;
    const [r0, r1] = g.frame.visibleRowRange();
    const where = new Map<RowNode<T>, [number, RowView<T>]>();
    for (const [idx, view] of this.rendered)
      if (view.version === this.version) where.set(view.node, [idx, view]);
    const kept = new Map<number, RowView<T>>();
    const from = new Map<RowView<T>, number>();
    for (let i = r0; i < r1; i++) {
      const hit = where.get(rows[i]);
      if (!hit) continue;
      kept.set(i, hit[1]);
      from.set(hit[1], hit[0]);
    }
    for (const [idx, view] of this.rendered) if (!from.has(view)) this.removeRow(idx);
    this.rendered = kept;
    const set = nodes === 'all' ? null : new Set(nodes);
    const open = g.editing.current;
    for (const [idx, view] of kept) {
      const n = view.node;
      const old = from.get(view)!;
      if (!sameSpans(view.spans, this.colSpans(idx))) {
        this.removeRow(idx);
        continue;
      }
      if (old === idx && set && !set.has(n) && !n.group && !n.children?.length) continue;
      if (old !== idx) {
        const aria = String(this.ariaIndex(idx));
        for (const p of PANES) {
          const row = view.rows[p];
          if (!row) continue;
          row.classList.toggle('gn-row-odd', idx % 2 === 1);
          row.classList.toggle('gn-row-even', idx % 2 === 0);
          row.classList.toggle('gn-row-hover', idx === this.hoverIndex);
          row.dataset.r = String(idx);
          row.setAttribute('aria-rowindex', aria);
          this.place(row, idx, p);
        }
        this.moved.push([idx, view]);
      }
      const dataClass = this.dataClass(n);
      if (dataClass.join(' ') !== view.dataClass.join(' ')) {
        for (const p of PANES) {
          const row = view.rows[p];
          if (!row) continue;
          if (view.dataClass.length) row.classList.remove(...view.dataClass);
          if (dataClass.length) row.classList.add(...dataClass);
        }
        view.dataClass = dataClass;
      }
      if (old !== idx && view.style)
        for (const p of PANES) {
          // the position was written above: a style that set it wins again
          const row = view.rows[p];
          if (row) applyStyle(row, view.style);
        }
      if (g.opts.rowStyle || view.style) this.restyle(view, idx);
      for (const [ci, cell] of view.cells) {
        if (open && open.node === n && open.colIndex === ci) continue;
        this.updateCell(view, idx, ci, cell);
      }
    }
    this.render();
  }

  /**
   * Draws one cell afresh and writes it into the cell on the page. Mounted content there is
   * offered the new content (`MountedContent.update`) and stays when it takes it; otherwise
   * it is cleaned up and the new content mounted, in the same cell element. True when the
   * cell's content changed.
   */
  private updateCell(view: RowView<T>, idx: number, ci: number, cell: HTMLElement): boolean {
    const { g } = this;
    const pending: PendingMount[] = [];
    g.mounts.pending = pending;
    let fresh: HTMLElement;
    try {
      fresh = createCell(g, view.node, g.columns.displayed[ci], idx, ci);
      this.applySpan(fresh, view, ci);
      this.applyMerge(fresh, view, idx, ci);
    } finally {
      g.mounts.pending = null;
    }
    // a merged cell below the first row of its run drops its content
    const live = pending.filter((p) => fresh.contains(p.host));
    const old = g.mounts.of(cell);
    if (!live.length && !old.length) return morph(cell, fresh);
    const keep = new Map<Node, Node>();
    const used = new Set<Mounted>();
    const list: Mounted[] = [];
    const toMount: Array<[PendingMount, number]> = [];
    live.forEach((p, i) => {
      const o = old.length === live.length ? old[i] : undefined;
      if (o?.host && cell.contains(o.host) && p.content.update?.(o.host)) {
        keep.set(p.host, o.host);
        used.add(o);
        list[i] = { host: o.host, content: p.content, cleanup: o.cleanup };
      } else toMount.push([p, i]);
    });
    for (const o of old) if (!used.has(o)) o.cleanup?.();
    for (const [p, i] of toMount) {
      const cleanup = p.content.mount(p.host);
      list[i] = {
        host: p.host,
        content: p.content,
        cleanup: typeof cleanup === 'function' ? cleanup : undefined,
      };
    }
    g.mounts.set(
      cell,
      list.filter((m) => m.cleanup || m.content?.update),
    );
    return morph(cell, fresh, keep) || toMount.length > 0;
  }

  /** Writes `rowStyle` into the row's elements again, keeping them. */
  private restyle(view: RowView<T>, idx: number): void {
    const next = this.g.opts.rowStyle?.(view.node) ?? undefined;
    if (sameStyle(view.style, next)) return;
    for (const p of PANES) {
      const row = view.rows[p];
      if (!row) continue;
      for (const k of Object.keys(view.style ?? {})) {
        if (k.startsWith('--')) row.style.removeProperty(k);
        else (row.style as unknown as Record<string, string>)[k] = '';
      }
      // what the grid itself sets: a property the old style overrode comes back
      this.place(row, idx, p);
      if (next) applyStyle(row, next);
    }
    view.style = next;
  }

  /** The grid's own position and size of a row element. */
  private place(row: HTMLElement, index: number, p: Pane): void {
    const { g } = this;
    const rh = g.heights.cellHeight(index);
    row.style.transform = `translateY(${g.heights.top(index)}px)`;
    row.style.height = `${rh}px`;
    // cells center their text with this line height
    if (rh !== g.heights.base) row.style.setProperty('--gn-row-height', `${rh}px`);
    else row.style.removeProperty('--gn-row-height');
    row.style.width = `${g.columns.widths[p]}px`;
  }

  /** Classes of a row that come from its data: its state and `rowClass`. */
  private dataClass(node: RowNode<T>): string[] {
    const out: string[] = [];
    if (node.state !== 'normal') out.push(`gn-row-${node.state}`);
    const extra = this.g.opts.rowClass?.(node);
    if (extra) out.push(...extra.split(/\s+/).filter(Boolean));
    return out;
  }

  clear(): void {
    for (const idx of [...this.rendered.keys()]) this.removeRow(idx);
  }

  /** Merge runs per merged column, recomputed when rows or values change. */
  private mergeRuns(): Map<number, MergeRuns> {
    const { g } = this;
    const version = g.rows.dataVersion;
    if (
      this.merges?.display === g.display &&
      this.merges.columns === g.columns.displayed &&
      this.merges.version === version &&
      this.merges.user === g.sheetSvc.mergeVersion
    ) {
      return this.merges.runs;
    }
    const runs = new Map<number, MergeRuns>();
    const rows = g.display.rows;
    const spanning = g.columns.displayed.some((c) => c.def.colSpan);
    g.columns.displayed.forEach((col, ci) => {
      const rule = col.def.merge;
      const rowSpan = col.def.rowSpan;
      if ((!rule && !rowSpan) || !col.isData) return;
      const n = rows.length;
      // a cell under another cell's colSpan, or one that spans itself, is not drawn on its own:
      // it ends the run above and starts none, or the run's merged cell would be hidden with it
      const spanned = (i: number) => {
        const sp = spanning ? this.colSpans(i) : null;
        return !!sp && (sp.start[ci] !== ci || sp.end[ci] !== ci);
      };
      if (rowSpan) {
        const open = (i: number) => !rows[i].group && !rows[i].loading && !spanned(i);
        const spanOf = (i: number) => rowSpan(g.cellParams(rows[i], col, i));
        runs.set(ci, { ...rowSpanRuns(n, spanOf, open), span: true });
        return;
      }
      const start = new Int32Array(n);
      const end = new Int32Array(n);
      let prev: unknown;
      let prevSpanned = false;
      for (let i = 0; i < n; i++) {
        const node = rows[i];
        const isSpanned = spanned(i);
        const value = node.group ? undefined : col.getValue(node.data);
        const joins =
          i > 0 &&
          !node.group &&
          !node.loading &&
          !rows[i - 1].group &&
          !rows[i - 1].loading &&
          !isSpanned &&
          !prevSpanned &&
          !isBlank(value) &&
          (typeof rule === 'function' ? rule(rows[i - 1].data, node.data) : isSame(prev, value));
        start[i] = joins ? start[i - 1] : i;
        prev = value;
        prevSpanned = isSpanned;
      }
      for (let i = n - 1; i >= 0; i--)
        end[i] = i < n - 1 && start[i + 1] === start[i] ? end[i + 1] : i;
      runs.set(ci, { start, end });
    });
    // merged areas (`mergeCells`) over more than one row: one real cell, like a row span, in
    // their first column (`colSpans` widens it over the other columns)
    for (const b of g.sheetSvc.boxes()) {
      if (b.r1 === b.r0) continue;
      let run = runs.get(b.c0);
      if (!run) {
        const n = rows.length;
        run = { start: new Int32Array(n), end: new Int32Array(n) };
        for (let i = 0; i < n; i++) run.start[i] = run.end[i] = i;
        runs.set(b.c0, run);
      }
      run.span = true;
      for (let i = b.r0; i <= b.r1; i++) {
        run.start[i] = b.r0;
        run.end[i] = b.r1;
      }
    }
    this.merges = {
      display: g.display,
      columns: g.columns.displayed,
      version,
      user: g.sheetSvc.mergeVersion,
      runs,
    };
    return runs;
  }

  render(): void {
    const { g } = this;
    const [r0, r1] = g.frame.visibleRowRange();
    const rows = g.display.rows;
    // a merged cell lives in the first row of its run: keep that row while the run is in view
    const anchors = new Set<number>();
    // frozen rows are always drawn
    const frozen = g.sheetSvc.frozenRows;
    for (let i = 0; i < frozen; i++) anchors.add(i);
    for (const { start } of this.mergeRuns().values()) {
      if (r0 < start.length && start[r0] < r0) anchors.add(start[r0]);
    }
    const editing = g.editing.current;
    const rowEdit = g.editing.rowSession;
    // a row in full-row editing stays in the DOM while scrolled away: its editors hold the draft
    if (rowEdit) {
      if (rowEdit.rowIndex < rows.length) anchors.add(rowEdit.rowIndex);
    } else if (
      editing &&
      !anchors.has(editing.rowIndex) &&
      (editing.rowIndex < r0 || editing.rowIndex >= r1)
    ) {
      // the edited row is leaving the viewport: finish the edit (which redraws)
      g.editing.commitQuietly();
      if (!g.editing.current) return;
    }
    const [c0, c1] = g.frame.visibleCenterRange();
    for (const [idx, view] of this.rendered) {
      const wanted = (idx >= r0 && idx < r1) || anchors.has(idx);
      if (!wanted || view.node !== rows[idx] || view.version !== this.version) {
        this.removeRow(idx);
      }
    }
    const start = g.columns.centerStart;
    const centerCount = g.columns.panes.center.length;
    const auto = g.heights.auto;
    const toMeasure = new Set<RowView<T>>();
    const created: Array<[number, RowView<T>]> = [];
    for (const i of [...anchors, ...range(r0, r1)]) {
      let view = this.rendered.get(i);
      if (!view) {
        view = this.createRow(i);
        created.push([i, view]);
        if (auto) toMeasure.add(view);
      }
      // center columns come and go with horizontal scroll
      for (const [ci, cell] of view.cells) {
        const local = ci - start;
        // a spanning cell stays while any column it covers is in view
        const last = (view.spans ? view.spans.end[ci] : ci) - start;
        if (local < 0 || local >= centerCount || (local < c1 && last >= c0)) continue;
        if (editing && editing.rowIndex === i && editing.colIndex === ci) continue;
        this.g.mounts.dispose(cell);
        cell.remove();
        view.cells.delete(ci);
      }
      const rowEl = view.rows.center;
      if (!rowEl) continue;
      for (let local = c0; local < c1; local++) {
        const ci = view.spans ? view.spans.start[start + local] : start + local;
        if (view.cells.has(ci)) continue;
        const cell = createCell(g, view.node, g.columns.displayed[ci], i, ci);
        this.applySpan(cell, view, ci);
        this.applyMerge(cell, view, i, ci);
        rowEl.appendChild(cell);
        view.cells.set(ci, cell);
        if (auto && g.columns.displayed[ci].def.autoHeight) toMeasure.add(view);
      }
    }
    this.stackMerges();
    if (toMeasure.size) this.measure(toMeasure);
    this.placeDetails();
    if (this.before) this.slide([...created, ...this.moved]);
    this.moved = [];
  }

  // ------------------------------------------------------------ row animation

  /** Where the rendered rows were, by row id, before a change that may move them. */
  private before: Map<string, number> | null = null;

  /**
   * `animateRows`: remembers where the rendered rows are, before sorting, filtering, opening
   * a group, moving, adding or removing rows. The next render slides them from there.
   */
  snapshot(): void {
    if (!this.g.opts.animateRows || reducedMotion()) return;
    const tops = new Map<string, number>();
    for (const [idx, view] of this.rendered) {
      if (this.g.display.rows[idx] === view.node) tops.set(view.node.id, this.g.heights.top(idx));
    }
    this.before = tops;
  }

  /**
   * Slides the rows that were in view before the change from their old place to the new one
   * (built again, or kept and moved by `moveRows`). Rows that come from outside the viewport
   * (or are new) just appear, and so do rows that leave it: a row drawn in the buffer above or
   * below the view would cross the whole view on its way, leaving its new place blank until
   * it arrives, and a sort would blink.
   */
  private slide(created: Array<[number, RowView<T>]>): void {
    const before = this.before!;
    this.before = null;
    const { heights, frame } = this.g;
    const top = frame.scroller.scrollTop;
    const bottom = top + frame.bodyViewportHeight;
    const inView = (y: number, h: number) => y + h > top && y < bottom;
    for (const [idx, view] of created) {
      const from = before.get(view.node.id);
      const to = heights.top(idx);
      if (from === undefined || from === to) continue;
      const h = heights.cellHeight(idx);
      if (!inView(from, h) || !inView(to, h)) continue;
      for (const p of PANES) {
        const row = view.rows[p];
        if (typeof row?.animate !== 'function') continue;
        const anim = row.animate(
          [{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }],
          { duration: ROW_ANIMATION_MS, easing: 'ease-in-out' },
        );
        // opaque and on top while it slides, so rows crossing each other do not show through
        row.classList.add('gn-row-moving');
        const done = () => row.classList.remove('gn-row-moving');
        anim.onfinish = done;
        anim.oncancel = done;
      }
    }
  }

  /**
   * Rows are stacking contexts (they move with transform), so a merged cell can only cover
   * the rows below it if its row is above them. Anchor rows of merges are stacked so an
   * earlier one is above a later one: a merged cell then also covers the anchor rows of
   * merges in other columns that start inside it (and their cells, lines and outlines do
   * not cut through it). Overlays of the body read --gn-merge-z to stay on top.
   */
  private stackMerges(): void {
    if (!this.mergeRuns().size) return;
    const anchors = [...this.rendered]
      .filter(([, v]) => PANES.some((p) => v.rows[p]?.classList.contains('gn-row-merge-anchor')))
      .sort((a, b) => b[0] - a[0]);
    anchors.forEach(([, view], i) => {
      for (const p of PANES) {
        const row = view.rows[p];
        if (row) row.style.zIndex = String(i + 1);
      }
    });
    this.g.root.style.setProperty('--gn-merge-z', String(anchors.length));
  }

  // ------------------------------------------------------------ master–detail panels

  /**
   * Open detail panels by master row. They live apart from the row elements, so content
   * (another grid, a form) survives the master row being redrawn after an edit.
   */
  private details = new Map<RowNode<T>, HTMLElement>();
  private detailLayer: HTMLElement | null = null;
  private detailObserver: ResizeObserver | null = null;
  private detailOf = new WeakMap<Element, RowNode<T>>();
  /** The strip under the special columns beside each detail panel. */
  private gutters = new Map<RowNode<T>, HTMLElement>();

  /** Creates, moves and removes detail panels for the open master rows in view. */
  private placeDetails(): void {
    const { g } = this;
    const { heights } = g;
    const wanted = new Map<RowNode<T>, number>();
    if (g.details.anyOpen)
      for (const [idx, view] of this.rendered)
        if (g.details.isOpen(view.node) && g.display.rows[idx] === view.node)
          wanted.set(view.node, idx);
    for (const [node, panel] of this.details) if (!wanted.has(node)) this.removeDetail(node, panel);
    if (!wanted.size) return;
    if (!this.detailLayer?.isConnected) {
      // a zero-size layer stuck to the left edge: panels span the viewport, not the columns
      this.detailLayer = el('div', 'gn-detail-layer');
      this.detailLayer.setAttribute('role', 'presentation');
      g.frame.body.el.prepend(this.detailLayer);
    }
    const width = g.frame.scroller.clientWidth || g.columns.widths.center;
    // the special columns (checkbox, row number, status) run on past the panel: it starts after
    // them, and their gutter carries the master row's state bar down beside it
    let gutter = 0;
    for (const c of g.columns.displayed) {
      if (!c.special) break;
      gutter += c.width;
    }
    const fresh: RowNode<T>[] = [];
    const key = this.responsiveKey();
    for (const [node, idx] of wanted) {
      let panel = this.details.get(node);
      // responsive details came or went: build the panel again
      if (panel && !!this.panelKeys.get(panel) !== !!key) {
        this.removeDetail(node, panel);
        panel = undefined;
      }
      if (!panel) {
        panel = this.createDetail(node, idx);
        fresh.push(node);
      } else if (key && this.panelKeys.get(panel) !== key) {
        // other columns hidden, or values changed: only the list of values is redrawn
        const list = panel.querySelector<HTMLElement>(
          ':scope > .gn-detail-inner > .gn-responsive-detail',
        );
        if (list) this.fillResponsive(list, node, idx);
        fresh.push(node);
      }
      this.panelKeys.set(panel, key);
      const top = `translateY(${heights.bottom(idx)}px)`;
      const height = `${g.details.height(node)}px`;
      panel.style.transform = top;
      panel.style.height = height;
      panel.style.left = `${gutter}px`;
      panel.style.width = `${Math.max(0, width - gutter)}px`;
      let side = this.gutters.get(node);
      if (gutter && !side) {
        side = el('div', 'gn-detail-gutter', this.detailLayer!);
        side.setAttribute('aria-hidden', 'true');
        this.gutters.set(node, side);
      } else if (!gutter && side) {
        side.remove();
        this.gutters.delete(node);
        side = undefined;
      }
      if (side) {
        side.className = `gn-detail-gutter gn-detail-gutter-${node.state}`;
        side.style.transform = top;
        side.style.height = height;
        side.style.width = `${gutter}px`;
      }
    }
    if (g.details.autoHeight && fresh.length) {
      let changed = false;
      for (const node of fresh) {
        const inner = this.details.get(node)!.firstElementChild as HTMLElement;
        if (inner.offsetHeight > 0 && g.details.measure(node, inner.offsetHeight)) changed = true;
      }
      if (changed && this.measuring < 3) {
        this.measuring++;
        try {
          this.reposition();
        } finally {
          this.measuring--;
        }
      }
    }
  }

  /** What the responsive details of open panels show: hidden columns and data version. */
  private responsiveKey(): string {
    const { g } = this;
    if (!g.adaptive.active) return '';
    return `${g.adaptive.hidden.map((c) => c.colId).join(',')}|${g.rows.dataVersion}`;
  }

  private panelKeys = new WeakMap<HTMLElement, string>();

  /** The values of the columns `responsive` hid, as a list of names and values. */
  private fillResponsive(list: HTMLElement, node: RowNode<T>, rowIndex: number): void {
    const { g } = this;
    g.mounts.dispose(list);
    list.replaceChildren();
    for (const col of g.adaptive.hidden) {
      const item = el('div', 'gn-responsive-item', list);
      item.dataset.colId = col.colId;
      el('dt', 'gn-responsive-label', item).textContent = col.header;
      const value = el('dd', 'gn-responsive-value', item);
      cellContent(g, value, g.cellParams(node, col, rowIndex), list);
    }
  }

  private createDetail(node: RowNode<T>, rowIndex: number): HTMLElement {
    const { g } = this;
    const panel = el('div', 'gn-detail', this.detailLayer!);
    panel.setAttribute('role', 'region');
    const inner = el('div', 'gn-detail-inner', panel);
    if (g.adaptive.active) {
      panel.classList.add('gn-detail-responsive');
      panel.setAttribute('aria-label', g.text('responsiveDetailLabel'));
      this.fillResponsive(el('dl', 'gn-responsive-detail', inner), node, rowIndex);
      if (g.details.hasContent(node)) {
        // the app's own content keeps its height under the values
        const content = el('div', 'gn-detail-content', inner);
        if (g.opts.detailHeight !== 'auto')
          content.style.height = `${g.details.contentHeight(node)}px`;
        appendContent(g, content, g.opts.detailRenderer!({ data: node.data, node }), panel);
      }
    } else appendContent(g, inner, g.opts.detailRenderer!({ data: node.data, node }), panel);
    this.details.set(node, panel);
    if (g.details.autoHeight && typeof ResizeObserver !== 'undefined') {
      // content that settles later (images, framework components) changes the height
      this.detailObserver ??= new ResizeObserver((entries) => {
        if (g.destroyed) return;
        let changed = false;
        for (const entry of entries) {
          const n = this.detailOf.get(entry.target);
          const h = (entry.target as HTMLElement).offsetHeight;
          if (n && h > 0 && g.details.measure(n, h)) changed = true;
        }
        if (changed) this.reposition();
      });
      this.detailOf.set(inner, node);
      this.detailObserver.observe(inner);
    }
    return panel;
  }

  private removeDetail(node: RowNode<T>, panel: HTMLElement): void {
    const inner = panel.firstElementChild;
    if (inner) this.detailObserver?.unobserve(inner);
    this.g.mounts.disposeWithin(panel);
    panel.remove();
    this.details.delete(node);
    this.gutters.get(node)?.remove();
    this.gutters.delete(node);
  }

  /** The detail panel of a row, while it is open and rendered. */
  detailElement(node: RowNode<T>): HTMLElement | undefined {
    return this.details.get(node);
  }

  /** Removes every detail panel (the grid is being destroyed). */
  disposeDetails(): void {
    for (const [node, panel] of this.details) this.removeDetail(node, panel);
    this.detailObserver?.disconnect();
    this.detailObserver = null;
  }

  private measuring = 0;

  /** Measures the autoHeight cells of new rows; moves the rows when a height changed. */
  private measure(views: Set<RowView<T>>): void {
    const { g } = this;
    const cells: Array<[RowView<T>, HTMLElement]> = [];
    for (const view of views) {
      if (view.node.group || view.node.loading) continue;
      for (const [ci, cell] of view.cells) {
        if (g.columns.displayed[ci]?.def.autoHeight && !cell.classList.contains('gn-cell-merged'))
          cells.push([view, cell]);
      }
    }
    if (!cells.length) return;
    // write all, then read all: one layout pass
    for (const [, cell] of cells) cell.style.height = 'auto';
    const tallest = new Map<RowView<T>, number>();
    for (const [view, cell] of cells)
      tallest.set(view, Math.max(tallest.get(view) ?? 0, Math.ceil(cell.offsetHeight)));
    for (const [, cell] of cells) cell.style.height = '';
    let changed = false;
    for (const [view, h] of tallest) if (h > 0 && g.heights.measure(view.node, h)) changed = true;
    // a guard against content whose height depends on the row's height
    if (changed && this.measuring < 3) {
      this.measuring++;
      try {
        this.reposition();
      } finally {
        this.measuring--;
      }
    }
  }

  /** Moves rendered rows to their current tops and heights (after heights changed). */
  reposition(): void {
    const { g } = this;
    const { heights } = g;
    g.frame.sizeBody();
    g.frame.fillGutter();
    for (const [idx, view] of this.rendered) {
      const top = heights.top(idx);
      const h = heights.cellHeight(idx);
      for (const p of PANES) {
        const row = view.rows[p];
        if (!row) continue;
        row.style.transform = `translateY(${top}px)`;
        row.style.height = `${h}px`;
        if (h !== heights.base) row.style.setProperty('--gn-row-height', `${h}px`);
        else row.style.removeProperty('--gn-row-height');
      }
      const runs = this.mergeRuns();
      for (const [ci, cell] of view.cells) {
        const run = runs.get(ci);
        if (!run || !cell.classList.contains('gn-cell-merged')) continue;
        const mh = heights.bottom(run.end[idx]) - top;
        cell.style.height = `${mh}px`;
        cell.style.lineHeight = `${mh - 1}px`;
      }
    }
    // rows may have moved into or out of view
    this.render();
    this.paint();
  }

  private spanCache = new WeakMap<
    RowNode<T>,
    { displayed: unknown; display: unknown; version: number; user: number; spans: ColSpans | null }
  >();

  /** Column spans of a display row, or null when none of its cells spans. */
  colSpans(rowIndex: number): ColSpans | null {
    const { g } = this;
    const node = g.display.rows[rowIndex];
    const cols = g.columns.displayed;
    const merged = g.sheetSvc.hasMerges;
    if (!node || node.group || node.loading || (!merged && !cols.some((c) => c.def.colSpan)))
      return null;
    const version = g.rows.dataVersion;
    const user = g.sheetSvc.mergeVersion;
    const cached = this.spanCache.get(node);
    if (
      cached &&
      cached.displayed === cols &&
      cached.version === version &&
      cached.user === user &&
      (!merged || cached.display === g.display)
    )
      return cached.spans;
    const n = cols.length;
    const start = new Int32Array(n);
    const end = new Int32Array(n);
    let any = false;
    // spans stop at the edge of their pinned side
    const left = g.columns.panes.left.length;
    const center = g.columns.panes.center.length;
    for (const [a, b] of [
      [0, left],
      [left, left + center],
      [left + center, n],
    ]) {
      for (let i = a; i < b;) {
        const fn = cols[i].def.colSpan;
        let s = fn ? Math.floor(fn(g.cellParams(node, cols[i], rowIndex)) || 1) : 1;
        s = Math.max(1, Math.min(s, b - i));
        if (s > 1) any = true;
        for (let j = i; j < i + s; j++) {
          start[j] = i;
          end[j] = i + s - 1;
        }
        i += s;
      }
    }
    // merged areas cover their columns in every row they span
    if (merged)
      for (const b of g.sheetSvc.boxes()) {
        if (rowIndex < b.r0 || rowIndex > b.r1 || b.c1 === b.c0) continue;
        for (let j = b.c0; j <= b.c1; j++) {
          start[j] = b.c0;
          end[j] = b.c1;
        }
        any = true;
      }
    const spans = any ? { start, end } : null;
    this.spanCache.set(node, { displayed: cols, display: g.display, version, user, spans });
    return spans;
  }

  /** First and last column of the spanning cell that covers a position, or null. */
  colSpanAt(rowIndex: number, colIndex: number): [number, number] | null {
    const spans = this.colSpans(rowIndex);
    if (!spans || colIndex < 0 || colIndex >= spans.start.length) return null;
    const s = spans.start[colIndex];
    const e = spans.end[colIndex];
    return s === e ? null : [s, e];
  }

  /** Widens a cell over the columns it spans. */
  private applySpan(cell: HTMLElement, view: RowView<T>, ci: number): void {
    const end = view.spans?.end[ci] ?? ci;
    if (end === ci) return;
    const cols = this.g.columns.displayed;
    cell.style.width = `${cols[end].left + cols[end].width - cols[ci].left}px`;
    cell.classList.add('gn-cell-spanned');
    if (end === cols.length - 1) cell.classList.add('gn-cell-end');
    cell.setAttribute('aria-colspan', String(end - ci + 1));
  }

  /** Stretches the first cell of a merge run over the run; later cells of the run stay empty. */
  private applyMerge(cell: HTMLElement, view: RowView<T>, index: number, ci: number): void {
    const run = this.mergeRuns().get(ci);
    if (!run || run.start[index] === run.end[index]) return;
    if (run.start[index] !== index) {
      cell.classList.add('gn-cell-merged-cont');
      this.g.mounts.dispose(cell);
      cell.replaceChildren();
      // under a row span the cell does not exist for assistive technology: the span covers it
      if (run.span) cell.setAttribute('aria-hidden', 'true');
      return;
    }
    const { heights } = this.g;
    const h = heights.bottom(run.end[index]) - heights.top(index);
    cell.classList.add('gn-cell-merged');
    if (run.span) {
      cell.classList.add('gn-cell-rowspan');
      cell.setAttribute('aria-rowspan', String(run.end[index] - index + 1));
    }
    cell.style.height = `${h}px`;
    cell.style.lineHeight = `${h - 1}px`;
    for (const p of PANES) view.rows[p]?.classList.add('gn-row-merge-anchor');
  }

  private removeRow(idx: number): void {
    const view = this.rendered.get(idx);
    if (!view) return;
    if (this.g.mounts.size) for (const cell of view.cells.values()) this.g.mounts.dispose(cell);
    for (const p of PANES) view.rows[p]?.remove();
    this.rendered.delete(idx);
  }

  /** A row's `aria-rowindex`: after the header rows, counting the rows of earlier pages. */
  private ariaIndex(index: number): number {
    const { g } = this;
    return (
      g.frame.headerRows +
      1 +
      g.pinned.count('top') +
      index +
      (g.opts.pagination ? g.state.page * g.state.pageSize : 0)
    );
  }

  private createRow(index: number): RowView<T> {
    const { g } = this;
    const node = g.display.rows[index];
    const ariaIndex = this.ariaIndex(index);
    const view: RowView<T> = {
      node,
      spans: this.colSpans(index),
      version: this.version,
      rows: { left: null, center: null, right: null },
      cells: new Map(),
      dataClass: this.dataClass(node),
      style: g.opts.rowStyle?.(node) ?? undefined,
    };
    const frozen = g.sheetSvc.frozenRows;
    let cls = `gn-row ${index % 2 ? 'gn-row-odd' : 'gn-row-even'}`;
    if (index < frozen) cls += ' gn-row-frozen';
    if (index === frozen - 1) cls += ' gn-row-frozen-last';
    if (node.group) cls += ` gn-row-group gn-level-${node.level}`;
    if (node.total) cls += ` gn-row-total gn-row-${node.total}-total`;
    if (node.selected) cls += ' gn-row-selected';
    if (g.editing.rowSession?.node === node) cls += ' gn-row-editing';
    if (index === this.hoverIndex) cls += ' gn-row-hover';
    if (view.dataClass.length) cls += ` ${view.dataClass.join(' ')}`;

    const offsets: Record<Pane, number> = {
      left: 0,
      center: g.columns.centerStart,
      right: g.columns.centerStart + g.columns.panes.center.length,
    };
    for (const p of PANES) {
      const cols = g.columns.panes[p];
      if (!cols.length) continue;
      // the frozen rows go to their own band, which stays under the header
      const row = el('div', cls, index < frozen ? g.frame.frozen[p] : g.frame.body[p]);
      this.place(row, index, p);
      row.dataset.r = String(index);
      row.dataset.rowId = String(node.id);
      row.setAttribute('role', 'row');
      row.setAttribute('aria-rowindex', String(ariaIndex));
      if (g.hierarchical) {
        row.setAttribute('aria-level', String(node.level + 1));
        if (g.canOpen(node)) row.setAttribute('aria-expanded', String(node.expanded));
        if (node.childrenState === 'loading') row.setAttribute('aria-busy', 'true');
      }
      if (view.style) applyStyle(row, view.style);
      view.rows[p] = row;
      if (p === 'center') continue; // filled by render() for the visible columns only
      cols.forEach((col, i) => {
        const ci = offsets[p] + i;
        if (view.spans && view.spans.start[ci] !== ci) return; // under a spanning cell
        const cell = createCell(g, node, col, index, ci);
        this.applySpan(cell, view, ci);
        this.applyMerge(cell, view, index, ci);
        row.appendChild(cell);
        view.cells.set(ci, cell);
      });
    }
    this.rendered.set(index, view);
    return view;
  }

  /** Records the row under the mouse (-1: none) and marks it in every pane. */
  setHover(index: number): void {
    this.mouseRow = index;
    this.syncHover();
  }

  /** Hides the hover tint after a navigation key, until the mouse moves again. */
  pauseHover(paused: boolean): void {
    if (paused === this.hoverPaused) return;
    this.hoverPaused = paused;
    this.syncHover();
  }

  private syncHover(): void {
    const index = this.hoverPaused || this.g.selection.isMulti ? -1 : this.mouseRow;
    if (index === this.hoverIndex) return;
    this.toggleHover(this.hoverIndex, false);
    this.hoverIndex = index;
    this.toggleHover(index, true);
  }

  private toggleHover(index: number, on: boolean): void {
    const view = this.rendered.get(index);
    if (view) for (const p of PANES) view.rows[p]?.classList.toggle('gn-row-hover', on);
  }

  /** The drawn cell of a row node in a display column, if that row is on screen. */
  renderedCell(node: RowNode<T>, colIndex: number): HTMLElement | undefined {
    for (const view of this.rendered.values())
      if (view.node === node) return view.cells.get(colIndex);
    return undefined;
  }

  findCell(rowIndex: number, colIndex: number): HTMLElement | undefined {
    return this.rendered.get(rowIndex)?.cells.get(colIndex);
  }

  /** Finds the body cell an event happened in. */
  /**
   * Finds the cell under an event target. A merged cell belongs to the first row of its run;
   * with `clientY` the hit resolves to the row of the run that lies under the pointer.
   */
  cellAt(target: EventTarget | null, clientY?: number): CellHit | null {
    if (!this.g.owns(target)) return null; // a detail panel's content, maybe another grid
    const cell =
      closest(target, '.gn-cell', this.g.frame.body.el) ??
      closest(target, '.gn-cell', this.g.frame.frozen.el);
    if (!cell) return null;
    const row = cell.parentElement as HTMLElement | null;
    if (!row?.dataset.r) return null;
    let rowIndex = Number(row.dataset.r);
    const colIndex = Number(cell.dataset.c);
    if (clientY !== undefined && cell.classList.contains('gn-cell-merged')) {
      const run = this.mergeRuns().get(colIndex);
      // a row span is one cell: it belongs to its first row wherever it is hit
      if (run && !run.span) {
        const { heights } = this.g;
        const y = heights.top(rowIndex) + clientY - cell.getBoundingClientRect().top;
        rowIndex = Math.max(rowIndex, Math.min(run.end[rowIndex], heights.indexAt(y)));
      }
    }
    return { rowIndex, colIndex, cell };
  }

  /** First and last row of the merged cell that covers a position, or null when it is not merged. */
  mergeSpan(rowIndex: number, colIndex: number): [number, number] | null {
    const run = this.mergeRuns().get(colIndex);
    if (!run || rowIndex < 0 || rowIndex >= run.start.length) return null;
    const start = run.start[rowIndex];
    const end = run.end[rowIndex];
    return start === end ? null : [start, end];
  }

  /** First and last row of the row span (`column.rowSpan`) that covers a position, or null. */
  rowSpanAt(rowIndex: number, colIndex: number): [number, number] | null {
    return this.mergeRuns().get(colIndex)?.span ? this.mergeSpan(rowIndex, colIndex) : null;
  }

  /** True when a row span from a row above covers this cell: it is not drawn, nor editable. */
  rowSpanCovered(rowIndex: number, colIndex: number): boolean {
    const span = this.rowSpanAt(rowIndex, colIndex);
    return !!span && span[0] !== rowIndex;
  }

  /** Grows a range until every merged cell it touches lies wholly inside it, as Excel does. */
  expandToMerges(range: CellRange): CellRange {
    range = this.g.sheetSvc.expand(this.expandToSpans(range));
    const runs = this.mergeRuns();
    if (!runs.size) return range;
    let { startRow, endRow } = range;
    for (let changed = true; changed;) {
      changed = false;
      for (const [ci, run] of runs) {
        if (ci < range.startCol || ci > range.endCol) continue;
        const s = run.start[startRow] ?? startRow;
        const e = run.end[endRow] ?? endRow;
        if (s < startRow || e > endRow) {
          startRow = Math.min(startRow, s);
          endRow = Math.max(endRow, e);
          changed = true;
        }
      }
    }
    return startRow === range.startRow && endRow === range.endRow
      ? range
      : { ...range, startRow, endRow };
  }

  /** Widens a range to whole spanning cells (`column.colSpan`). */
  private expandToSpans(range: CellRange): CellRange {
    if (!this.g.sheetSvc.hasMerges && !this.g.columns.displayed.some((c) => c.def.colSpan))
      return range;
    let { startCol, endCol } = range;
    for (let r = range.startRow; r <= range.endRow; r++) {
      const spans = this.colSpans(r);
      if (!spans) continue;
      startCol = Math.min(startCol, spans.start[startCol]);
      endCol = Math.max(endCol, spans.end[endCol]);
    }
    return startCol === range.startCol && endCol === range.endCol
      ? range
      : { ...range, startCol, endCol };
  }

  /** The cell that shows a position: for a row inside a merged run, the run's merged cell. */
  visibleCell(rowIndex: number, colIndex: number): HTMLElement | undefined {
    const span = this.colSpanAt(rowIndex, colIndex);
    if (span) colIndex = span[0];
    const run = this.mergeRuns().get(colIndex);
    return this.findCell(
      run && rowIndex < run.start.length ? run.start[rowIndex] : rowIndex,
      colIndex,
    );
  }

  /** Updates focus, range and row-selection classes without rebuilding cells. */
  paint(): void {
    const sel = this.g.selection;
    const r = this.g.paintedRange();
    const f = sel.focus;
    const multi = sel.isMulti;
    // In a range, the cell where it started is the active cell (as in Excel and AG Grid): it
    // is left unfilled, and the range outline replaces the focus outline, so only one border shows.
    const active = multi ? sel.anchor : f;
    const runs = this.mergeRuns();
    const finder = this.g.maybe('find');
    const cols = this.g.columns.displayed;
    const rowSelectable = this.g.opts.rowSelection !== 'none';
    let focusCell: HTMLElement | undefined;
    for (const [idx, view] of this.rendered) {
      const n = view.node;
      const rowSelected = n.group
        ? n.group.leaves.length > 0 && n.group.leaves.every((x) => x.selected)
        : n.selected;
      const rowFocused = !!f && f.rowIndex === idx;
      for (const p of PANES) {
        view.rows[p]?.classList.toggle('gn-row-selected', rowSelected);
        view.rows[p]?.classList.toggle('gn-row-focused', rowFocused);
        if (rowSelectable) setAria(view.rows[p], 'aria-selected', String(rowSelected));
      }
      const box = view.rows.left?.querySelector('.gn-cell-check .gn-checkbox');
      if (box) {
        box.classList.toggle('gn-checked', rowSelected);
        box.setAttribute('aria-checked', String(rowSelected));
      }
      for (const [ci, cell] of view.cells) {
        // a merged cell covers the rows down to the end of its run; the cells it hides show nothing
        const run = runs.get(ci);
        const hidden = !!run && run.start[idx] !== idx;
        const last = run && !hidden ? run.end[idx] : idx;
        const lastCol = view.spans ? view.spans.end[ci] : ci;
        const inR =
          !hidden &&
          !!r &&
          multi &&
          last >= r.startRow &&
          idx <= r.endRow &&
          lastCol >= r.startCol &&
          ci <= r.endCol;
        const isActive =
          !hidden &&
          !!active &&
          active.colIndex >= ci &&
          active.colIndex <= lastCol &&
          active.rowIndex >= idx &&
          active.rowIndex <= last;
        const cl = cell.classList;
        cl.toggle('gn-cell-focus', isActive && !multi);
        cl.toggle('gn-cell-range', inR && !isActive);
        cl.toggle('gn-cell-range-active', inR && isActive);
        const match = finder?.query && cols[ci] ? finder.matchOf(n, cols[ci].colId) : 0;
        cl.toggle('gn-cell-match', match === 1);
        cl.toggle('gn-cell-match-current', match === 2);
        setAria(cell, 'aria-selected', multi && inR ? 'true' : null);
        if (
          !hidden &&
          f &&
          f.colIndex >= ci &&
          f.colIndex <= lastCol &&
          f.rowIndex >= idx &&
          f.rowIndex <= last
        )
          focusCell = cell;
      }
    }
    this.setActiveCell(focusCell);
    this.paintRange();
    this.syncHover();
  }

  private readonly focusId = `gn-focus-${++focusSeq}`;
  private focusEl: HTMLElement | null = null;

  /**
   * The grid keeps the keyboard focus on its root; `aria-activedescendant` points screen
   * readers at the focused cell, so moving with the arrows reads each cell.
   */
  private setActiveCell(cell: HTMLElement | undefined): void {
    if (this.focusEl && this.focusEl !== cell && this.focusEl.id === this.focusId)
      this.focusEl.removeAttribute('id');
    this.focusEl = cell ?? null;
    if (cell) cell.id = this.focusId;
    // the header has the keyboard: the root points at its cell
    if (this.g.headerKeys.active) return;
    setAria(this.g.grid, 'aria-activedescendant', cell ? this.focusId : null);
  }

  /** One box per pane, laid over the range, so the outline is continuous across cells. */
  private rangeBoxes: Partial<Record<Pane, HTMLElement>> = {};
  /** Dashed boxes over the cells a fill-handle drag will write. */
  private fillBoxes: Partial<Record<Pane, HTMLElement>> = {};
  /** Area shown while the fill handle is dragged, or null. */
  fillPreview: CellRange | null = null;

  /** True when the range shows the fill handle: on, and some column can be edited. */
  get fillHandleOn(): boolean {
    const { opts, columns } = this.g;
    if (opts.fillHandle === false || !opts.enableRangeSelection) return false;
    return !!opts.editable || columns.all.some((c) => !!c.def.editable);
  }

  private paintRange(): void {
    const { g } = this;
    const r = g.paintedRange();
    const multi = g.selection.isMulti;
    const fill = this.fillHandleOn;
    // One outline for both: thick round the focused cell (the whole merged or spanning cell
    // it belongs to), thin round a range of several cells. It lies over the rows, so rows
    // and merged cells never cut through it.
    const f = g.selection.focus;
    const box =
      r && multi
        ? r
        : f && f.rowIndex < g.display.rows.length && f.colIndex < g.columns.displayed.length
          ? this.expandToMerges({
              startRow: f.rowIndex,
              endRow: f.rowIndex,
              startCol: f.colIndex,
              endCol: f.colIndex,
            })
          : null;
    this.drawBoxes(box, this.rangeBoxes, 'gn-range-box', fill);
    for (const box of Object.values(this.rangeBoxes))
      box?.classList.toggle('gn-range-single', !multi);
    this.drawBoxes(this.fillPreview, this.fillBoxes, 'gn-fill-box', false);
  }

  /** Outlines of the same kind drawn in the frozen rows' band, by the body's outlines. */
  private frozenBoxes = new WeakMap<object, Partial<Record<Pane, HTMLElement>>>();

  /** Draws a range outline: in the body, and for the part over frozen rows, in their band. */
  private drawBoxes(
    r: CellRange | null,
    boxes: Partial<Record<Pane, HTMLElement>>,
    cls: string,
    handle: boolean,
  ): void {
    const { g } = this;
    const frozen = g.sheetSvc.frozenRows;
    let top = this.frozenBoxes.get(boxes);
    if (!top) this.frozenBoxes.set(boxes, (top = {}));
    if (!frozen || !r) {
      this.drawBoxesIn(r, boxes, cls, handle, g.frame.body);
      this.drawBoxesIn(null, top, cls, false, g.frame.frozen);
      return;
    }
    const upper = r.startRow < frozen ? { ...r, endRow: Math.min(r.endRow, frozen - 1) } : null;
    const lower = r.endRow >= frozen ? { ...r, startRow: Math.max(r.startRow, frozen) } : null;
    this.drawBoxesIn(lower, boxes, cls, handle, g.frame.body);
    this.drawBoxesIn(upper, top, cls, handle && !lower, g.frame.frozen);
    // the outline runs on across the band's edge: no line there
    for (const b of Object.values(boxes)) b?.classList.toggle('gn-range-open-top', !!upper);
    for (const b of Object.values(top)) b?.classList.toggle('gn-range-open-bottom', !!lower);
  }

  private drawBoxesIn(
    r: CellRange | null,
    boxes: Partial<Record<Pane, HTMLElement>>,
    cls: string,
    handle: boolean,
    set: PaneSet,
  ): void {
    const { g } = this;
    const { heights } = g;
    let offset = 0;
    for (const p of PANES) {
      const cols = g.columns.panes[p];
      const first = offset;
      const last = offset + cols.length - 1;
      offset += cols.length;
      const from = r ? Math.max(r.startCol, first) : 0;
      const to = r ? Math.min(r.endCol, last) : -1;
      let box = boxes[p];
      if (!r || from > to) {
        if (box) box.hidden = true;
        continue;
      }
      if (!box || box.parentElement !== set[p]) {
        box?.remove();
        box = boxes[p] = el('div', cls, set[p]);
      }
      const a = cols[from - first];
      const b = cols[to - first];
      box.hidden = false;
      // the pinned panes draw a 1px edge over the center pane: keep the outline clear of it
      let x = a.left;
      let w = b.left + b.width - a.left;
      if (p === 'center' && from === first && r.startCol >= first && g.columns.panes.left.length) {
        x += 1;
        w -= 1;
      }
      if (p === 'center' && to === last && r.endCol <= last && g.columns.panes.right.length) w -= 1;
      const y = heights.top(r.startRow);
      box.style.transform = `translate(${x}px, ${y}px)`;
      box.style.width = `${w}px`;
      box.style.height = `${heights.bottom(r.endRow) - y}px`;
      // the range continues into the next pane: no edge on that side
      box.classList.toggle('gn-range-open-left', r.startCol < first);
      box.classList.toggle('gn-range-open-right', r.endCol > last);
      // On the grid's last column or row the handle's target stops at the cell: past the
      // content it widened the scroll area, so focusing that cell showed a scrollbar and shifted it.
      box.classList.toggle('gn-range-edge-right', r.endCol >= g.columns.displayed.length - 1);
      box.classList.toggle('gn-range-edge-bottom', r.endRow >= g.display.rows.length - 1);
      // small square on the last cell of the range, in the pane that holds it: drag it to fill
      const ends = handle && r.endCol <= last;
      let knob = box.querySelector<HTMLElement>('.gn-range-handle');
      if (ends && !knob) knob = el('span', 'gn-range-handle', box);
      if (knob) knob.hidden = !ends;
    }
  }
}
