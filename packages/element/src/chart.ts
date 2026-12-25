// gridnova-element/chart: `<gridnova-chart>`. An entry of its own, so that a page without charts
// does not need gridnova-charts.
import {
  createChart,
  type ChartHandle,
  type ChartOptions,
  type ChartPoint,
  type RangeChartType,
} from 'gridnova-charts';

export * from 'gridnova-charts';

/** Chart options other than `data`, which has its own property. */
export type GridNovaChartElementOptions<R = Record<string, unknown>> = Partial<
  Omit<ChartOptions<R>, 'data'>
>;

/** `event.detail` of `gn-mark-click`. */
export interface GridNovaMarkClickDetail {
  point: ChartPoint;
  /** The click or key press on the mark. */
  event: Event;
}

/** `event.detail` of `gn-type-change`. */
export interface GridNovaTypeChangeDetail {
  type: RangeChartType;
}

type AttrType = 'string' | 'boolean' | 'size';

/**
 * Scalar options that can also be set as HTML attributes. The title is `chart-title`: a
 * `title` attribute would also give the whole element the browser's own tooltip.
 */
const ATTRIBUTES: Record<string, [option: string, type: AttrType]> = {
  type: ['type', 'string'],
  'chart-title': ['title', 'string'],
  theme: ['theme', 'string'],
  locale: ['locale', 'string'],
  height: ['height', 'size'],
  tools: ['tools', 'boolean'],
  'legend-toggle': ['legendToggle', 'boolean'],
  animate: ['animate', 'boolean'],
};

function parseAttr(value: string | null, type: AttrType): unknown {
  if (value === null) return undefined;
  if (type === 'boolean') return value !== 'false';
  if (type === 'size') {
    // a bare number is pixels, as the option's number; anything else is CSS (`50vh`)
    const n = Number(value);
    return value.trim() === '' ? undefined : Number.isNaN(n) ? value : n;
  }
  return value;
}

// Importing on the server must not throw: there is no HTMLElement there.
const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * `<gridnova-chart>`: a chart without a grid as a custom element, for plain pages and any
 * framework. Rendered in the light DOM, so `gridnova/style.css`,
 * `gridnova-charts/style.css` and the theme classes apply.
 */
export class GridNovaChartElement<R = Record<string, unknown>> extends Base {
  static get observedAttributes(): string[] {
    return Object.keys(ATTRIBUTES);
  }

  #chart: ChartHandle<R> | null = null;
  #data: R[] = [];
  #options: GridNovaChartElementOptions<R> = {};
  /** What the chart was last given, to send only what changed. */
  #applied: Record<string, unknown> = {};
  #destroyPending = false;

  /** The chart's handle (`setFormat`, `toPng`, `download`, …), or null while not in the page. */
  get chart(): ChartHandle<R> | null {
    return this.#chart;
  }

  /** The rows: one category each. A new array draws again (`setData`). */
  get data(): R[] {
    return this.#data;
  }
  set data(rows: R[]) {
    this.#data = rows ?? [];
    this.#chart?.setData(this.#data);
  }

  /**
   * The chart's type: the one shown, or the one it will be drawn with. Reflected to the `type`
   * attribute, which wins over `options.type`.
   */
  get type(): RangeChartType {
    return this.#chart?.type ?? (this.#effective().type as RangeChartType | undefined) ?? 'bar';
  }
  set type(type: RangeChartType | null) {
    if (type) this.setAttribute('type', type);
    else this.removeAttribute('type');
  }

  /** Every other chart option. Attributes, when present, win over the same key here. */
  get options(): GridNovaChartElementOptions<R> {
    return this.#options;
  }
  set options(options: GridNovaChartElementOptions<R>) {
    this.#options = options ?? {};
    this.#sync();
  }

  connectedCallback(): void {
    // Properties set before the element was defined sit on the instance and hide the setters.
    for (const key of ['data', 'options', 'type'] as const) {
      if (Object.prototype.hasOwnProperty.call(this, key)) {
        const value = (this as Record<string, unknown>)[key];
        delete (this as Record<string, unknown>)[key];
        (this as Record<string, unknown>)[key] = value;
      }
    }
    this.#destroyPending = false;
    if (this.#chart) return; // moved in the page: keep the chart and its state
    // custom elements are inline by default, which takes no height
    const display = getComputedStyle(this).display;
    if (!display || display === 'inline') this.style.display = 'block';
    const options = this.#effective();
    // drawn into the element itself: the chart takes the element's height, or its own default
    this.#chart = createChart<R>(this, {
      ...(options as GridNovaChartElementOptions<R>),
      data: this.#data,
      onMarkClick: (point, event) => {
        this.#options.onMarkClick?.(point, event);
        this.dispatchEvent(
          new CustomEvent<GridNovaMarkClickDetail>('gn-mark-click', {
            detail: { point, event },
            bubbles: true,
            composed: true,
          }),
        );
      },
      onTypeChange: (type) => {
        // the chart shows it already: the attribute follows without a setOptions back
        this.#applied = { ...this.#applied, type };
        this.setAttribute('type', type);
        this.#options.onTypeChange?.(type);
        this.dispatchEvent(
          new CustomEvent<GridNovaTypeChangeDetail>('gn-type-change', {
            detail: { type },
            bubbles: true,
            composed: true,
          }),
        );
      },
    });
    this.#applied = options;
  }

  disconnectedCallback(): void {
    // A move (remove + insert in the same task) reconnects before this runs.
    this.#destroyPending = true;
    queueMicrotask(() => {
      if (this.#destroyPending) this.#destroy();
    });
  }

  attributeChangedCallback(): void {
    this.#sync();
  }

  #destroy(): void {
    this.#destroyPending = false;
    this.#chart?.destroy();
    this.#chart = null;
    this.#applied = {};
  }

  /** `options` with the attributes on top; the handlers are called through wrappers. */
  #effective(): Record<string, unknown> {
    const out: Record<string, unknown> = { ...this.#options };
    delete out.onMarkClick;
    delete out.onTypeChange;
    for (const [attr, [option, type]] of Object.entries(ATTRIBUTES)) {
      const value = parseAttr(this.getAttribute(attr), type);
      if (value !== undefined) out[option] = value;
    }
    return out;
  }

  #sync(): void {
    const chart = this.#chart;
    if (!chart) return;
    const next = this.#effective();
    const prev = this.#applied;
    const changed: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
      if (prev[key] !== next[key]) changed[key] = next[key];
    }
    this.#applied = next;
    if (Object.keys(changed).length) chart.setOptions(changed);
  }
}

/**
 * Registers the chart element under `tag` (default `gridnova-chart`) and returns its class.
 * Calling it again for a tag already defined returns the existing class.
 */
export function defineChart(tag = 'gridnova-chart'): typeof GridNovaChartElement {
  if (typeof customElements === 'undefined') return GridNovaChartElement;
  const existing = customElements.get(tag);
  if (existing) return existing as typeof GridNovaChartElement;
  // One class can back only one tag, so each tag gets its own subclass.
  const cls = class extends GridNovaChartElement {};
  customElements.define(tag, cls);
  return cls as unknown as typeof GridNovaChartElement;
}
