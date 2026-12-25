import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  inject,
  Input,
  NgZone,
  Output,
  ViewChild,
  type OnChanges,
  type OnDestroy,
  type SimpleChanges,
} from '@angular/core';
import {
  createChart,
  type ChartHandle,
  type ChartOptions,
  type ChartPoint,
  type RangeChartType,
} from 'gridnova-charts';

/** What `(markClick)` emits: the point the mark stands for and the click or key press. */
export interface GnChartMarkClick {
  point: ChartPoint;
  event: Event;
}

/** The inputs passed on to the chart as options (all but `data`, which has `setData`). */
const OPTION_INPUTS = [
  'category',
  'series',
  'type',
  'title',
  'types',
  'tools',
  'format',
  'theme',
  'locale',
  'localeText',
  'components',
  'height',
  'tooltip',
  'legendToggle',
  'animate',
] as const satisfies ReadonlyArray<keyof ChartOptions>;

/**
 * `<gn-chart>`: a gridnova chart without a grid, as a standalone Angular component.
 *
 * ```html
 * <gn-chart #chart [data]="sales" category="month" type="line" title="Sales"
 *           (markClick)="onMark($event.point)" />
 * <button (click)="chart.chart?.download('png')">Download</button>
 * ```
 */
@Component({
  selector: 'gn-chart',
  standalone: true,
  // no style attribute and no injected <style>: a strict CSP has nothing to refuse
  template: '<div #host></div>',
  // `title="…"` is the chart's title, not a browser tooltip over the whole chart
  host: { '[attr.title]': 'null' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GnChartComponent<R = Record<string, unknown>> implements OnChanges, OnDestroy {
  /** The rows: one category each. A new array draws again; mutating the array is not seen. */
  @Input({ required: true }) data: R[] = [];
  @Input() category?: ChartOptions<R>['category'];
  @Input() series?: ChartOptions<R>['series'];
  @Input() type?: ChartOptions<R>['type'];
  @Input() title?: string;
  @Input() types?: ChartOptions<R>['types'];
  @Input() tools?: boolean;
  @Input() format?: ChartOptions<R>['format'];
  @Input() theme?: string;
  @Input() locale?: string;
  @Input() localeText?: ChartOptions<R>['localeText'];
  @Input() components?: ChartOptions<R>['components'];
  @Input() height?: number | string;
  @Input() tooltip?: ChartOptions<R>['tooltip'];
  @Input() legendToggle?: boolean;
  @Input() animate?: boolean;

  /** A press on a mark, or Enter / Space on the mark the arrow keys are on. */
  @Output() markClick = new EventEmitter<GnChartMarkClick>();
  /** The user picked another type with the head's buttons (`types`): `[(type)]` follows it. */
  @Output() typeChange = new EventEmitter<RangeChartType>();

  @ViewChild('host', { static: true }) private host!: ElementRef<HTMLDivElement>;

  private readonly zone = inject(NgZone);
  private handle: ChartHandle<R> | null = null;
  private destroyed = false;

  /** The chart's handle (`setFormat`, `toPng`, `download`, …), or null before the first render. */
  get chart(): ChartHandle<R> | null {
    return this.handle;
  }

  constructor() {
    // runs in the browser only, so server rendering outputs just the empty host
    afterNextRender(() => this.create());
  }

  ngOnChanges(changes: SimpleChanges): void {
    const chart = this.handle;
    if (!chart) return; // create() reads the current inputs
    this.zone.runOutsideAngular(() => {
      const patch: Record<string, unknown> = {};
      for (const key of OPTION_INPUTS) if (changes[key] && key !== 'type') patch[key] = this[key];
      if (Object.keys(patch).length) chart.setOptions(patch);
      // `[(type)]` hands back the type the chart already shows: no second draw
      if (changes['type'] && this.type && this.type !== chart.type) chart.setType(this.type);
      if (changes['data']) chart.setData(this.data ?? []);
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.handle?.destroy();
    this.handle = null;
  }

  private create(): void {
    if (this.destroyed || this.handle) return;
    const options: Record<string, unknown> = {};
    for (const key of OPTION_INPUTS) if (this[key] !== undefined) options[key] = this[key];
    // The chart's own listeners (pointer moves, resizes) must not trigger change detection.
    this.handle = this.zone.runOutsideAngular(() =>
      createChart<R>(this.host.nativeElement, {
        ...(options as Partial<ChartOptions<R>>),
        data: this.data ?? [],
        onMarkClick: (point, event) => {
          // re-enter the zone only when someone listens
          if (this.markClick.observed) this.zone.run(() => this.markClick.emit({ point, event }));
        },
        onTypeChange: (type) => {
          this.type = type;
          if (this.typeChange.observed) this.zone.run(() => this.typeChange.emit(type));
        },
      }),
    );
  }
}
