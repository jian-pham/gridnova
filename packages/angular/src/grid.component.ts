import {
  afterNextRender,
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  createComponent,
  ElementRef,
  EnvironmentInjector,
  EventEmitter,
  inject,
  Injector,
  Input,
  isSignal,
  NgZone,
  Output,
  reflectComponentType,
  ViewChild,
  type Type,
  type ComponentRef,
  type OnChanges,
  type OnDestroy,
  type SimpleChanges,
} from '@angular/core';
import {
  createGrid,
  GRID_EVENTS,
  type CellRendererResult,
  type ColumnDef,
  type Grid,
  type GridEventName,
  type GridEvents,
  type GridIconName,
  type GridOptions,
  type IconSpec,
  type RowData,
} from 'gridnova';
import {
  isNgCell,
  type NgCell,
  type NgColumnDef,
  type NgGridOptions,
  type NgIconSpec,
} from './types';

/** Events whose names are also DOM events: `(copy)` on the host would get both. */
const RENAMED = { copy: 'gridCopy', paste: 'gridPaste', scroll: 'gridScroll' } as const;
type OutputName<K extends GridEventName> = K extends keyof typeof RENAMED ? (typeof RENAMED)[K] : K;

/** The output that carries a grid event (`cellValueChanged`, `gridCopy`, …). */
export function outputName<K extends GridEventName>(event: K): OutputName<K> {
  return ((RENAMED as Record<string, string>)[event] ?? event) as OutputName<K>;
}

/** Options that only apply when the grid is created. */
const CREATE_ONLY = new Set(['plugins']);

/**
 * `<gn-grid>`: the gridnova grid as a standalone Angular component.
 *
 * ```html
 * <gn-grid #grid [columns]="columns" [rowData]="rows" [options]="{ editable: true }"
 *          (cellValueChanged)="onChange($event)" />
 * <button (click)="grid.api?.save()">Save</button>
 * ```
 */
@Component({
  selector: 'gn-grid',
  standalone: true,
  // sized by gridnova.css (gn-grid, .gn-host): no style attribute and no injected <style>, so a
  // strict Content Security Policy (style-src without 'unsafe-inline') has nothing to refuse
  template: '<div #host class="gn-host"></div>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GnGridComponent<T = RowData> implements OnChanges, OnDestroy {
  /** Column definitions. A new array replaces them. */
  @Input({ required: true }) columns: NgColumnDef<T>[] = [];
  /** Rows. A new array replaces them; mutating the array is not seen. */
  @Input() rowData: T[] = [];
  /** Every other grid option. Changed keys are applied; `plugins` only at creation. */
  @Input() options: NgGridOptions<T> = {};

  // One output per grid event (the list is checked against GRID_EVENTS at compile time).
  @Output() ready = new EventEmitter<GridEvents<T>['ready']>();
  @Output() destroy = new EventEmitter<GridEvents<T>['destroy']>();
  @Output() cellClick = new EventEmitter<GridEvents<T>['cellClick']>();
  @Output() cellDoubleClick = new EventEmitter<GridEvents<T>['cellDoubleClick']>();
  @Output() cellContextMenu = new EventEmitter<GridEvents<T>['cellContextMenu']>();
  @Output() cellKeyDown = new EventEmitter<GridEvents<T>['cellKeyDown']>();
  @Output() headerClick = new EventEmitter<GridEvents<T>['headerClick']>();
  @Output() headerDoubleClick = new EventEmitter<GridEvents<T>['headerDoubleClick']>();
  @Output() headerContextMenu = new EventEmitter<GridEvents<T>['headerContextMenu']>();
  @Output() headerGroupClick = new EventEmitter<GridEvents<T>['headerGroupClick']>();
  @Output() headerGroupContextMenu = new EventEmitter<GridEvents<T>['headerGroupContextMenu']>();
  @Output() menuItemClick = new EventEmitter<GridEvents<T>['menuItemClick']>();
  @Output() beforeCellValueChange = new EventEmitter<GridEvents<T>['beforeCellValueChange']>();
  @Output() cellValueChanged = new EventEmitter<GridEvents<T>['cellValueChanged']>();
  @Output() cellValuesChanged = new EventEmitter<GridEvents<T>['cellValuesChanged']>();
  @Output() beforeEdit = new EventEmitter<GridEvents<T>['beforeEdit']>();
  @Output() editStart = new EventEmitter<GridEvents<T>['editStart']>();
  @Output() editStop = new EventEmitter<GridEvents<T>['editStop']>();
  @Output() validationError = new EventEmitter<GridEvents<T>['validationError']>();
  @Output() gridCopy = new EventEmitter<GridEvents<T>['copy']>();
  @Output() beforePaste = new EventEmitter<GridEvents<T>['beforePaste']>();
  @Output() gridPaste = new EventEmitter<GridEvents<T>['paste']>();
  @Output() beforeFill = new EventEmitter<GridEvents<T>['beforeFill']>();
  @Output() fill = new EventEmitter<GridEvents<T>['fill']>();
  @Output() beforeRowsAdd = new EventEmitter<GridEvents<T>['beforeRowsAdd']>();
  @Output() beforeImport = new EventEmitter<GridEvents<T>['beforeImport']>();
  @Output() imported = new EventEmitter<GridEvents<T>['imported']>();
  @Output() rowsAdded = new EventEmitter<GridEvents<T>['rowsAdded']>();
  @Output() beforeRowsDelete = new EventEmitter<GridEvents<T>['beforeRowsDelete']>();
  @Output() rowsDeleted = new EventEmitter<GridEvents<T>['rowsDeleted']>();
  @Output() rowEditStart = new EventEmitter<GridEvents<T>['rowEditStart']>();
  @Output() rowEditStop = new EventEmitter<GridEvents<T>['rowEditStop']>();
  @Output() rowsRemoved = new EventEmitter<GridEvents<T>['rowsRemoved']>();
  @Output() cellConflict = new EventEmitter<GridEvents<T>['cellConflict']>();
  @Output() transactionApplied = new EventEmitter<GridEvents<T>['transactionApplied']>();
  @Output() noteChanged = new EventEmitter<GridEvents<T>['noteChanged']>();
  @Output() cellFormatChanged = new EventEmitter<GridEvents<T>['cellFormatChanged']>();
  @Output() protectionChanged = new EventEmitter<GridEvents<T>['protectionChanged']>();
  @Output() protectionBlocked = new EventEmitter<GridEvents<T>['protectionBlocked']>();
  @Output() beforeLinkOpen = new EventEmitter<GridEvents<T>['beforeLinkOpen']>();
  @Output() queryAnswered = new EventEmitter<GridEvents<T>['queryAnswered']>();
  @Output() rowsRestored = new EventEmitter<GridEvents<T>['rowsRestored']>();
  @Output() beforeRowMove = new EventEmitter<GridEvents<T>['beforeRowMove']>();
  @Output() rowsMoved = new EventEmitter<GridEvents<T>['rowsMoved']>();
  @Output() rowDetailToggled = new EventEmitter<GridEvents<T>['rowDetailToggled']>();
  @Output() rowDataChanged = new EventEmitter<GridEvents<T>['rowDataChanged']>();
  @Output() hiddenRowsChanged = new EventEmitter<GridEvents<T>['hiddenRowsChanged']>();
  @Output() pivotChanged = new EventEmitter<GridEvents<T>['pivotChanged']>();
  @Output() changesCommitted = new EventEmitter<GridEvents<T>['changesCommitted']>();
  @Output() changesReverted = new EventEmitter<GridEvents<T>['changesReverted']>();
  @Output() historyChanged = new EventEmitter<GridEvents<T>['historyChanged']>();
  @Output() beforeSave = new EventEmitter<GridEvents<T>['beforeSave']>();
  @Output() saveStart = new EventEmitter<GridEvents<T>['saveStart']>();
  @Output() saveEnd = new EventEmitter<GridEvents<T>['saveEnd']>();
  @Output() beforeRowForm = new EventEmitter<GridEvents<T>['beforeRowForm']>();
  @Output() rowFormOpen = new EventEmitter<GridEvents<T>['rowFormOpen']>();
  @Output() rowFormSaved = new EventEmitter<GridEvents<T>['rowFormSaved']>();
  @Output() rowFormClose = new EventEmitter<GridEvents<T>['rowFormClose']>();
  @Output() selectionChanged = new EventEmitter<GridEvents<T>['selectionChanged']>();
  @Output() rangeChanged = new EventEmitter<GridEvents<T>['rangeChanged']>();
  @Output() focusChanged = new EventEmitter<GridEvents<T>['focusChanged']>();
  @Output() beforeSort = new EventEmitter<GridEvents<T>['beforeSort']>();
  @Output() sortChanged = new EventEmitter<GridEvents<T>['sortChanged']>();
  @Output() beforeFilter = new EventEmitter<GridEvents<T>['beforeFilter']>();
  @Output() filterChanged = new EventEmitter<GridEvents<T>['filterChanged']>();
  @Output() groupByChanged = new EventEmitter<GridEvents<T>['groupByChanged']>();
  @Output() rowToggled = new EventEmitter<GridEvents<T>['rowToggled']>();
  @Output() allRowsToggled = new EventEmitter<GridEvents<T>['allRowsToggled']>();
  @Output() gridScroll = new EventEmitter<GridEvents<T>['scroll']>();
  @Output() viewportChanged = new EventEmitter<GridEvents<T>['viewportChanged']>();
  @Output() densityChanged = new EventEmitter<GridEvents<T>['densityChanged']>();
  @Output() responsiveColumnsChanged = new EventEmitter<
    GridEvents<T>['responsiveColumnsChanged']
  >();
  @Output() listViewChanged = new EventEmitter<GridEvents<T>['listViewChanged']>();
  @Output() columnsChanged = new EventEmitter<GridEvents<T>['columnsChanged']>();
  @Output() beforeColumnMove = new EventEmitter<GridEvents<T>['beforeColumnMove']>();
  @Output() columnResized = new EventEmitter<GridEvents<T>['columnResized']>();
  @Output() columnMoved = new EventEmitter<GridEvents<T>['columnMoved']>();
  @Output() columnPinned = new EventEmitter<GridEvents<T>['columnPinned']>();
  @Output() columnInserted = new EventEmitter<GridEvents<T>['columnInserted']>();
  @Output() columnRemoved = new EventEmitter<GridEvents<T>['columnRemoved']>();
  @Output() mergedCellsChanged = new EventEmitter<GridEvents<T>['mergedCellsChanged']>();
  @Output() freezeChanged = new EventEmitter<GridEvents<T>['freezeChanged']>();
  @Output() columnVisible = new EventEmitter<GridEvents<T>['columnVisible']>();
  @Output() columnGroupOpened = new EventEmitter<GridEvents<T>['columnGroupOpened']>();
  @Output() rowsLoaded = new EventEmitter<GridEvents<T>['rowsLoaded']>();
  @Output() rowsLoadError = new EventEmitter<GridEvents<T>['rowsLoadError']>();
  @Output() childrenLoaded = new EventEmitter<GridEvents<T>['childrenLoaded']>();
  @Output() childrenLoadError = new EventEmitter<GridEvents<T>['childrenLoadError']>();
  @Output() pageChanged = new EventEmitter<GridEvents<T>['pageChanged']>();
  @Output() stateChanged = new EventEmitter<GridEvents<T>['stateChanged']>();
  @Output() aiColumnFilled = new EventEmitter<GridEvents<T>['aiColumnFilled']>();
  @Output() smartPasted = new EventEmitter<GridEvents<T>['smartPasted']>();

  @ViewChild('host', { static: true }) private host!: ElementRef<HTMLDivElement>;

  private readonly zone = inject(NgZone);
  private readonly appRef = inject(ApplicationRef);
  private readonly envInjector = inject(EnvironmentInjector);
  private readonly injector = inject(Injector);
  private grid: Grid<T> | null = null;
  private applied: Record<string, unknown> = {};
  private offs: Array<() => void> = [];
  private destroyed = false;
  /** Cell components waiting to be created, see `mountCell`. */
  private pending: MountedCell[] = [];
  /** The cell component in each element, so a pushed value can update its inputs. */
  private mountedCells = new WeakMap<HTMLElement, MountedCell>();
  private flushScheduled = false;

  /** The grid API (`save`, `getChanges`, `openRowForm`, …), or null before the first render. */
  get api(): Grid<T> | null {
    return this.grid;
  }

  constructor() {
    // runs in the browser only, so server rendering outputs just the empty host
    afterNextRender(() => this.create());
  }

  ngOnChanges(changes: SimpleChanges): void {
    const grid = this.grid;
    if (!grid) return; // create() reads the current inputs
    this.zone.runOutsideAngular(() => {
      if (changes['columns']) grid.setColumns(this.columns as ColumnDef<T>[]);
      if (changes['rowData']) grid.setRowData(this.rowData ?? []);
      if (changes['options']) this.syncOptions();
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.offs.forEach((off) => off());
    this.offs = [];
    this.grid?.destroy();
    this.grid = null;
  }

  /** Icons converted for the core, per `icons` object: an unchanged input stays equal. */
  private readonly iconCache = new WeakMap<object, GridOptions['icons']>();

  /** `options` as the core takes it: Angular icon components turned into markup. */
  private coreOptions(): Record<string, unknown> {
    const options = { ...(this.options ?? {}) } as Record<string, unknown>;
    const icons = options['icons'] as NgGridOptions<T>['icons'];
    if (icons) {
      let out = this.iconCache.get(icons);
      if (!out) {
        out = {};
        for (const [name, icon] of Object.entries(icons)) {
          const spec = this.iconSpec(icon as NgIconSpec);
          if (spec !== undefined) out[name as GridIconName] = spec;
        }
        this.iconCache.set(icons, out);
      }
      options['icons'] = out;
    }
    return options;
  }

  /** An icon → what the core draws. A component is rendered once and its markup kept. */
  private iconSpec(icon: NgIconSpec | null | undefined): IconSpec | undefined {
    if (icon === null || icon === undefined) return undefined;
    if (isNgCell(icon)) return this.iconMarkup(icon.component, icon.inputs);
    if (typeof icon === 'function' && reflectComponentType(icon as Type<unknown>)) {
      return this.iconMarkup(icon as Type<unknown>, {});
    }
    return icon as IconSpec;
  }

  private iconMarkup(component: Type<unknown>, inputs: Record<string, unknown>): string {
    const host = document.createElement('div');
    const ref = createComponent(component, {
      environmentInjector: this.envInjector,
      elementInjector: this.injector,
      hostElement: host,
    });
    for (const [key, value] of Object.entries(inputs)) ref.setInput(key, value);
    ref.changeDetectorRef.detectChanges();
    // Angular's anchors are comments: the icon needs only its elements
    const html = host.innerHTML.replace(/<!--[\s\S]*?-->/g, '').trim();
    ref.destroy();
    return html;
  }

  private create(): void {
    if (this.destroyed || this.grid) return;
    const options = this.coreOptions();
    // The grid's own listeners (scroll, pointer moves) must not trigger change detection.
    const grid = this.zone.runOutsideAngular(() =>
      createGrid<T>(this.host.nativeElement, {
        ...(options as Partial<GridOptions<T>>),
        adaptContent: (out) => this.adaptContent(out),
        columns: this.columns as ColumnDef<T>[],
        rowData: this.rowData ?? [],
      }),
    );
    this.grid = grid;
    this.applied = options;
    for (const name of GRID_EVENTS) {
      const output = (this as unknown as Record<string, EventEmitter<unknown>>)[outputName(name)];
      this.offs.push(
        grid.on(name, (payload: unknown) => {
          // re-enter the zone only for outputs someone listens to (scroll fires often)
          if (output.observed) this.zone.run(() => output.emit(payload));
        }),
      );
    }
  }

  private syncOptions(): void {
    const next = this.coreOptions();
    const prev = this.applied;
    const changed: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
      if (prev[key] !== next[key] && !CREATE_ONLY.has(key)) changed[key] = next[key];
    }
    this.applied = next;
    if (Object.keys(changed).length) this.grid!.setOptions(changed);
  }

  private adaptContent(out: unknown): CellRendererResult {
    if (!isNgCell(out)) return out as CellRendererResult;
    return {
      mount: (el) => {
        const item: (typeof this.pending)[number] = { cell: out, el };
        this.pending.push(item);
        this.mountedCells.set(el, item);
        if (!this.flushScheduled) {
          this.flushScheduled = true;
          queueMicrotask(() => this.flushCells());
        }
        return () => {
          this.mountedCells.delete(el);
          const i = this.pending.indexOf(item);
          if (i >= 0) this.pending.splice(i, 1);
          if (item.ref) {
            this.appRef.detachView(item.ref.hostView);
            item.ref.destroy();
          }
        };
      },
      // the same component in the cell: set the new inputs, the instance stays; an input the
      // new `ngCell` leaves out goes back to the component's own initial value, as a prop
      // left out does in React, Vue and Svelte
      update: (el) => {
        const item = this.mountedCells.get(el);
        if (!item || item.cell.component !== out.component) return false;
        const before = item.cell.inputs;
        item.cell = out;
        const ref = item.ref;
        if (ref) {
          this.zone.run(() => {
            for (const key of Object.keys(before))
              if (!(key in out.inputs) && item.initial?.has(key))
                ref.setInput(key, item.initial.get(key));
            for (const [key, value] of Object.entries(out.inputs)) ref.setInput(key, value);
            ref.changeDetectorRef.detectChanges();
          });
        }
        return true;
      },
    };
  }

  /**
   * Creates the waiting cell components in one pass inside the zone: their listeners then
   * run in the zone, and a scroll that draws 50 cells costs one change detection, not 50.
   */
  private flushCells(): void {
    this.flushScheduled = false;
    const batch = this.pending;
    this.pending = [];
    if (this.destroyed || !batch.length) return;
    this.zone.run(() => {
      for (const item of batch) {
        const host = item.el.appendChild(document.createElement('div'));
        host.style.display = 'contents'; // lay out as if the component were the cell content
        const ref = createComponent(item.cell.component, {
          environmentInjector: this.envInjector,
          elementInjector: this.injector, // DI from <gn-grid>'s place in the app
          hostElement: host,
        });
        item.initial = initialInputs(item.cell.component, ref.instance);
        for (const [key, value] of Object.entries(item.cell.inputs)) ref.setInput(key, value);
        this.appRef.attachView(ref.hostView);
        ref.changeDetectorRef.detectChanges();
        item.ref = ref;
      }
    });
  }
}

/** A cell component, waiting to be created (no `ref` yet) or created in `el`. */
interface MountedCell {
  cell: NgCell;
  el: HTMLElement;
  ref?: ComponentRef<unknown>;
  /** The component's input values before any was set, by input name. */
  initial?: Map<string, unknown>;
}

/**
 * The values a new component instance holds in its inputs before `setInput`, by the name
 * `setInput` takes (an alias when there is one). A signal input is read through its signal;
 * a required one has no value yet and is left out (it is never reset).
 */
function initialInputs(component: Type<unknown>, instance: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const inputs = reflectComponentType(component)?.inputs ?? [];
  const self = instance as Record<string, unknown>;
  for (const { propName, templateName } of inputs) {
    const value = self[propName];
    if (!isSignal(value)) {
      out.set(templateName, value);
      continue;
    }
    try {
      out.set(templateName, value());
    } catch {
      // input.required(): read before it is set
    }
  }
  return out;
}

/** Compile-time check: every grid event has its output. */
export type GnGridOutputs<T> = {
  [K in GridEventName as OutputName<K>]: EventEmitter<GridEvents<T>[K]>;
};
const _everyEventHasAnOutput = (c: GnGridComponent<RowData>): GnGridOutputs<RowData> => c;
void _everyEventHasAnOutput;
