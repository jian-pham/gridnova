import type {
  AdvancedFilter,
  AskResult,
  FilterCondition,
  FilterModel,
  FilterOperator,
  GridQuery,
  PivotConfig,
  QueryColumn,
  QueryContext,
} from '../types';
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import type { InputControl } from '../types';
import { el } from '../ui/elements';
import { parseIntervalName } from '../model/dateInterval';

type ViewQuery = Required<Omit<GridQuery, 'message'>>;

export const OPERATORS = new Set<FilterOperator>([
  'contains',
  'notContains',
  'equals',
  'notEquals',
  'startsWith',
  'endsWith',
  'gt',
  'gte',
  'lt',
  'lte',
  'between',
  'in',
  'blank',
  'notBlank',
  'and',
  'or',
]);
const SHOW_AS = new Set([
  'percentOfTotal',
  'percentOfRow',
  'percentOfColumn',
  'runningTotal',
  'percentOfParentRow',
  'percentOfParentColumn',
  'rank',
]);

/** A pivot value's `showAs` as a model may send it: a name, `{ differenceFrom }` or `{ rank }`. */
function validShowAs(s: unknown, fields: readonly unknown[]): boolean {
  if (typeof s === 'string') return SHOW_AS.has(s);
  if (!s || typeof s !== 'object') return false;
  const o = s as Record<string, unknown>;
  if ('differenceFrom' in o)
    return (
      typeof o.differenceFrom === 'string' &&
      fields.includes(o.differenceFrom) &&
      (o.percent === undefined || typeof o.percent === 'boolean')
    );
  if ('rank' in o)
    return (
      (o.rank === 'ascending' || o.rank === 'descending') &&
      (o.field === undefined || (typeof o.field === 'string' && fields.includes(o.field)))
    );
  return false;
}
/** Whether a part of a model's answer is an object whose keys can be read. */
function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object';
}

const PARTS = ['sort', 'filter', 'advancedFilter', 'quickFilter', 'groupBy', 'pivot', 'message'];

/** Thrown inside validation; collected as one message each. */
class QueryError extends Error {}

/** A deep copy of plain data: objects, arrays and dates; functions are left out. */
function clone<V>(v: V): V {
  if (v instanceof Date) return new Date(v.getTime()) as V;
  if (Array.isArray(v)) return v.map(clone) as V;
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (typeof x !== 'function') out[k] = clone(x);
    return out as V;
  }
  return v;
}

/**
 * Natural-language queries (`queryAssistant`, `grid.ask`): hands the question and a
 * description of the columns to the app's assistant, checks the view it answers with
 * (unknown columns and operators are rejected as a whole) and applies it as one undo step.
 * With the option set, a small input sits in the status bar.
 */
export class QueryService<T> {
  private controller: AbortController | null = null;
  private lastEntry: object | null = null;
  readonly bar: HTMLElement;
  private readonly input: InputControl;
  private readonly status: HTMLElement;
  private readonly undoButton: HTMLButtonElement;

  constructor(private readonly g: GridCore<T>) {
    const bar = (this.bar = el('form', 'gn-ask'));
    bar.hidden = true;
    bar.setAttribute('role', 'search');
    this.input = g.inputControl({
      value: '',
      kind: 'search',
      className: 'gn-ask-input',
      onInput: () => {},
    });
    bar.appendChild(this.input.el);
    if (this.input.el instanceof HTMLInputElement) this.input.el.autocomplete = 'off';
    const ask = el('button', 'gn-ask-button', bar) as HTMLButtonElement;
    ask.type = 'submit';
    this.undoButton = el('button', 'gn-ask-undo', bar) as HTMLButtonElement;
    this.undoButton.type = 'button';
    this.undoButton.hidden = true;
    this.status = el('span', 'gn-ask-status', bar);
    this.status.setAttribute('aria-live', 'polite');
    bar.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = this.input.value.trim();
      if (q) void this.ask(q, 'user');
    });
    // keys typed here are text, not grid navigation or shortcuts
    bar.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.controller) this.cancel();
      e.stopPropagation();
    });
    this.undoButton.addEventListener('click', () => this.undo());
    g.events.on('historyChanged', () => this.syncUndo());
  }

  /** Whether the input is shown: `queryAssistant` set and `queryBar` not false. */
  get barEnabled(): boolean {
    const o = this.g.opts;
    return !!o.queryAssistant && o.queryBar !== false;
  }

  /** Shows or hides the input in the status bar (`host`); called with the status bar's render. */
  render(host: HTMLElement): void {
    const { g } = this;
    const on = this.barEnabled;
    this.bar.hidden = !on;
    if (!on) return;
    if (this.bar.parentElement !== host) {
      // after the row count, before the range values
      host.insertBefore(this.bar, host.querySelector('.gn-pager-grow'));
    }
    const box = this.input.el;
    if (box instanceof HTMLInputElement) box.placeholder = g.text('askPlaceholder');
    box.setAttribute('aria-label', g.text('askLabel'));
    (this.bar.querySelector('.gn-ask-button') as HTMLElement).textContent = g.text('askButton');
    this.undoButton.textContent = g.text('askUndo');
  }

  // ------------------------------------------------------------ asking

  /** The columns and current view, as the assistant gets them. */
  context(signal: AbortSignal): QueryContext {
    const { g } = this;
    const pad = (n: number) => String(n).padStart(2, '0');
    const d = new Date();
    return {
      columns: this.dataColumns().map(describeColumn),
      current: this.current(),
      locale: g.opts.locale,
      today: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      signal,
    };
  }

  /**
   * Asks the assistant and applies its answer when it is valid. A newer question aborts an
   * older one, whose answer is then dropped.
   */
  async ask(question: string, origin: 'user' | 'api' = 'api'): Promise<AskResult> {
    const { g } = this;
    const assistant = g.opts.queryAssistant;
    if (!assistant) {
      return this.finish({ question, applied: false, errors: [g.text('askNoAssistant')] });
    }
    this.controller?.abort();
    const controller = (this.controller = new AbortController());
    this.setBusy(true);
    let query: GridQuery;
    try {
      query = await assistant(question, this.context(controller.signal));
    } catch (err) {
      if (controller.signal.aborted)
        return { question, applied: false, errors: [g.text('askCancelled')] };
      this.controller = null;
      this.setBusy(false);
      const reason = err instanceof Error ? err.message : String(err);
      if (origin === 'api') g.apiDepth++;
      try {
        return this.finish({ question, applied: false, errors: [reason] });
      } finally {
        if (origin === 'api') g.apiDepth--;
      }
    }
    if (controller.signal.aborted)
      return { question, query, applied: false, errors: [g.text('askCancelled')] };
    this.controller = null;
    this.setBusy(false);
    if (g.destroyed) return { question, query, applied: false, errors: [] };
    // events from here on carry the origin of the question
    if (origin === 'api') g.apiDepth++;
    try {
      const errors = this.validate(query);
      if (errors.length) return this.finish({ question, query, applied: false, errors });
      this.apply(this.normalize(query));
      return this.finish({ question, query, applied: true, errors: [] });
    } finally {
      if (origin === 'api') g.apiDepth--;
    }
  }

  /** Stops waiting for the assistant (its answer is dropped). */
  cancel(): void {
    if (!this.controller) return;
    this.controller.abort();
    this.controller = null;
    this.setBusy(false);
    this.status.textContent = '';
  }

  private finish(result: AskResult): AskResult {
    const { g } = this;
    if (result.applied) this.status.textContent = result.query?.message ?? g.text('askApplied');
    else this.status.textContent = g.text('askFailed', { reason: result.errors.join('; ') });
    this.status.classList.toggle('gn-ask-error', !result.applied);
    g.events.emit('queryAnswered', { ...result });
    return result;
  }

  private setBusy(on: boolean): void {
    this.bar.setAttribute('aria-busy', String(on));
    this.bar.classList.toggle('gn-ask-busy', on);
    if (on) {
      this.status.classList.remove('gn-ask-error');
      this.status.textContent = this.g.text('askWorking');
    }
  }

  // ------------------------------------------------------------ checking

  dataColumns(): Column<T>[] {
    const { g } = this;
    const model = g.pivot.active ? g.pivot.sourceColumns() : g.columns;
    return model.all.filter((c) => c.isData);
  }

  /** A data column by id or field; throws a readable error when there is none. */
  private column(name: unknown, what: string): Column<T> {
    if (typeof name !== 'string' || !name)
      throw new QueryError(this.g.text('askBadPart', { part: what }));
    const cols = this.dataColumns();
    const col = cols.find((c) => c.colId === name) ?? cols.find((c) => c.field === name);
    if (!col) throw new QueryError(this.g.text('askUnknownColumn', { column: name }));
    return col;
  }

  /** A group or pivot field: a column, or a column with a date interval (`date:month`). */
  private groupField(name: unknown, what: string): string {
    const parsed = typeof name === 'string' ? parseIntervalName(name) : null;
    if (parsed) return `${this.column(parsed.base, what).colId}:${parsed.interval}`;
    return this.column(name, what).colId;
  }

  private condition(c: unknown, what: string): void {
    const { g } = this;
    if (!isObject(c)) throw new QueryError(g.text('askBadPart', { part: what }));
    if (!(OPERATORS as ReadonlySet<unknown>).has(c.op))
      throw new QueryError(g.text('askBadOperator', { operator: String(c.op) }));
    if (c.op === 'and' || c.op === 'or') {
      if (!Array.isArray(c.conditions)) throw new QueryError(g.text('askBadPart', { part: what }));
      (c.conditions as unknown[]).forEach((x) => this.condition(x, what));
    } else if (c.op === 'in' && !Array.isArray(c.values) && !Array.isArray(c.value)) {
      throw new QueryError(g.text('askBadPart', { part: what }));
    }
  }

  private advanced(f: unknown): void {
    const { g } = this;
    if (!isObject(f) || !Array.isArray(f.conditions))
      throw new QueryError(g.text('askBadPart', { part: 'advancedFilter' }));
    if (f.op !== 'and' && f.op !== 'or')
      throw new QueryError(g.text('askBadOperator', { operator: String(f.op) }));
    for (const c of f.conditions as unknown[]) {
      if (isObject(c) && !('colId' in c) && Array.isArray(c.conditions)) this.advanced(c);
      else {
        const col = this.column(isObject(c) ? c.colId : undefined, 'advancedFilter');
        if (col.def.filter === false)
          throw new QueryError(g.text('askNotAllowed', { column: col.header }));
        this.condition(c, 'advancedFilter');
      }
    }
  }

  /** Problems with an answer, as messages; empty when it can be applied. */
  validate(query: GridQuery): string[] {
    const { g } = this;
    const errors: string[] = [];
    const check = (fn: () => void) => {
      try {
        fn();
      } catch (e) {
        if (e instanceof QueryError) errors.push(e.message);
        else throw e;
      }
    };
    if (!query || typeof query !== 'object' || Array.isArray(query))
      return [g.text('askBadPart', { part: 'query' })];
    for (const k of Object.keys(query))
      if (!PARTS.includes(k)) errors.push(g.text('askBadPart', { part: k }));

    // a model's answer: each part is checked before it is read
    const q = query as Record<string, unknown>;
    if (q.sort != null)
      check(() => {
        if (!Array.isArray(q.sort)) throw new QueryError(g.text('askBadPart', { part: 'sort' }));
        for (const s of q.sort as unknown[]) {
          // a sort item that is not an object has no column: column() throws for it
          const col = this.column(isObject(s) ? s.colId : undefined, 'sort');
          if (!isObject(s) || (s.dir !== 'asc' && s.dir !== 'desc'))
            throw new QueryError(g.text('askBadPart', { part: 'sort' }));
          if (col.def.sortable === false)
            throw new QueryError(g.text('askNotAllowed', { column: col.header }));
        }
      });
    if (q.filter != null)
      check(() => {
        if (!isObject(q.filter) || Array.isArray(q.filter))
          throw new QueryError(g.text('askBadPart', { part: 'filter' }));
        for (const [id, cond] of Object.entries(q.filter)) {
          const col = this.column(id, 'filter');
          if (col.def.filter === false)
            throw new QueryError(g.text('askNotAllowed', { column: col.header }));
          this.condition(cond, 'filter');
        }
      });
    if (q.advancedFilter != null) check(() => this.advanced(q.advancedFilter));
    if (q.quickFilter != null && typeof q.quickFilter !== 'string')
      errors.push(g.text('askBadPart', { part: 'quickFilter' }));
    if (q.groupBy != null)
      check(() => {
        if (!Array.isArray(q.groupBy))
          throw new QueryError(g.text('askBadPart', { part: 'groupBy' }));
        for (const id of q.groupBy as unknown[]) this.groupField(id, 'groupBy');
      });
    if (q.pivot != null)
      check(() => {
        const p = q.pivot;
        if (!isObject(p) || !Array.isArray(p.rows) || !Array.isArray(p.values))
          throw new QueryError(g.text('askBadPart', { part: 'pivot' }));
        // spread as given: `columns` that cannot be spread throws, as before
        const fields: unknown[] = [...(p.rows as unknown[]), ...((p.columns ?? []) as unknown[])];
        for (const id of fields) this.groupField(id, 'pivot');
        for (const v of p.values as unknown[]) {
          if (typeof v === 'string') this.column(v, 'pivot');
          else if (isObject(v)) {
            this.column(v.field, 'pivot');
            if (v.aggregate !== undefined && typeof v.aggregate !== 'string')
              throw new QueryError(g.text('askBadPart', { part: 'pivot' }));
            if (v.showAs !== undefined && !validShowAs(v.showAs, fields))
              throw new QueryError(g.text('askBadPart', { part: 'pivot' }));
          } else throw new QueryError(g.text('askBadPart', { part: 'pivot' }));
        }
      });
    if (q.message != null && typeof q.message !== 'string')
      errors.push(g.text('askBadPart', { part: 'message' }));
    return errors;
  }

  /**
   * A checked answer with fields turned into column ids. On select columns, `in` lists take
   * option values and text operators compare the shown label, so a label given to `in`
   * becomes its value and a value given to `equals` becomes its label (models mix them up).
   */
  normalize(query: GridQuery): GridQuery {
    const q = clone(query);
    const id = (name: string) => this.column(name, '').colId;
    const fixCond = (col: Column<T>, c: FilterCondition) => {
      if (c.op === 'and' || c.op === 'or') {
        c.conditions?.forEach((x) => fixCond(col, x));
        return;
      }
      if (!col.labelled || col.dynamicOptions) return;
      const opts = col.options;
      const toValue = (v: unknown) => {
        if (opts.some((o) => o.value === v)) return v;
        const hit = opts.find(
          (o) => typeof v === 'string' && o.label.toLowerCase() === v.toLowerCase(),
        );
        return hit ? hit.value : v;
      };
      if (c.op === 'in') {
        if (!Array.isArray(c.values) && Array.isArray(c.value)) {
          c.values = c.value;
          delete c.value;
        }
        c.values = (c.values ?? []).map(toValue);
      } else if (c.value !== undefined && !opts.some((o) => o.label === c.value)) {
        const hit = opts.find((o) => o.value === c.value);
        if (hit) c.value = hit.label;
      }
    };
    if (q.sort) q.sort = q.sort.map((s) => ({ colId: id(s.colId), dir: s.dir }));
    if (q.filter) {
      const out: FilterModel = {};
      for (const [name, cond] of Object.entries(q.filter)) {
        const col = this.column(name, '');
        fixCond(col, cond);
        out[col.colId] = cond;
      }
      q.filter = out;
    }
    const fixAdvanced = (f: AdvancedFilter) => {
      for (const c of f.conditions) {
        if ('colId' in c) {
          const col = this.column(c.colId, '');
          c.colId = col.colId;
          fixCond(col, c);
        } else fixAdvanced(c);
      }
    };
    if (q.advancedFilter) fixAdvanced(q.advancedFilter);
    if (q.groupBy) q.groupBy = q.groupBy.map((name) => this.groupField(name, ''));
    return q;
  }

  // ------------------------------------------------------------ applying and undo

  /** The view now: sort, filters, grouping and pivot of the grid's own rows. */
  current(): ViewQuery {
    const { g } = this;
    const saved = g.pivot.savedView;
    const pivot = g.pivot.config;
    // in pivot mode the grid's own view is kept aside until the pivot is turned off
    const state = pivot && saved ? saved : null;
    return clone({
      sort: state ? state.sort : g.view.getSort(),
      filter: state ? state.filter : g.view.getFilter(),
      advancedFilter: state ? state.advancedFilter : g.view.getAdvancedFilter(),
      quickFilter: g.state.quickFilter,
      groupBy: state ? state.groupBy : [...g.opts.groupBy],
      pivot: pivot ? pivotOf(pivot) : null,
    });
  }

  /** Shows `query` (a checked answer) and records it as one undo step. */
  apply(query: GridQuery): void {
    const before = this.current();
    this.set(query);
    const after = this.current();
    const entry = { kind: 'view' as const, before, after };
    this.lastEntry = entry;
    this.g.history.push(entry);
    this.g.edits.emitHistory();
  }

  /** Shows a view: the pivot off first, then sort, filters and groups, then the pivot. */
  set(query: GridQuery): void {
    const { g } = this;
    const { view } = g;
    g.editing.commitQuietly();
    const pivot = query.pivot !== undefined ? query.pivot : g.pivot.config;
    if (g.pivot.active) g.pivot.set(null);
    if (query.sort !== undefined) view.setSort(clone(query.sort ?? []));
    if (query.filter !== undefined) view.setFilter(clone(query.filter ?? {}));
    if (query.advancedFilter !== undefined) view.setAdvancedFilter(query.advancedFilter ?? null);
    if (query.quickFilter !== undefined) view.setQuickFilter(query.quickFilter ?? '');
    if (query.groupBy !== undefined) {
      const next = query.groupBy ?? [];
      if (next.join('\u0000') !== g.opts.groupBy.join('\u0000')) view.setGroupBy([...next]);
    }
    if (pivot) g.pivot.set(clone(pivot) as PivotConfig<T>);
  }

  /** Undoes the last answer while it is still the last undo step. */
  undo(): void {
    if (this.lastEntry && this.g.history.peekUndo() === this.lastEntry) this.g.edits.undo();
    this.syncUndo();
  }

  /** The Undo button shows while the last answer is the last undo step. */
  private syncUndo(): void {
    this.undoButton.hidden = !this.lastEntry || this.g.history.peekUndo() !== this.lastEntry;
  }

  dispose(): void {
    this.controller?.abort();
    this.controller = null;
  }
}

/** A column as assistants (the query assistant, AI columns, smart paste, agent tools) see it. */
export function describeColumn<T>(c: Column<T>): QueryColumn {
  const out: QueryColumn = {
    colId: c.colId,
    header: c.header,
    type: c.type,
    hidden: c.hidden,
    sortable: c.def.sortable !== false,
    filterable: c.def.filter !== false,
  };
  if (c.field) out.field = c.field;
  if (c.labelled && !c.dynamicOptions) out.options = c.options.map((o) => ({ ...o }));
  return out;
}

function pivotOf<R>(p: PivotConfig<R>): NonNullable<GridQuery['pivot']> {
  const out: NonNullable<GridQuery['pivot']> = {
    rows: [...p.rows],
    values: p.values.map((v) =>
      typeof v === 'string'
        ? v
        : { ...v, aggregate: typeof v.aggregate === 'function' ? undefined : v.aggregate },
    ),
  };
  if (p.columns) out.columns = [...p.columns];
  if (p.rowTotals !== undefined) out.rowTotals = p.rowTotals;
  if (p.grandTotals !== undefined) out.grandTotals = p.grandTotals;
  return out;
}
