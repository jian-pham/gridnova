// Keeps every bar and the scale on one axis. An edit redraws only its own row, but it can
// move the range (a new earliest start or latest end) or a tree parent's summary bar: after
// such a change the rows in view, and the header when the range moved, are drawn again.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { FeatureService } from '../../core/modules';
import { rangeOf } from './time';
import { drawnRanges, rangeKey } from './scale';
import { TimelineLinks } from './links';
import { schedule } from './schedule';
import { timelineKey } from './bar';

export class TimelineService<T> implements FeatureService {
  /** The rows' `dataVersion` the rows in view were last checked at. */
  private version = -1;
  /** The dependency arrows (`dependsOn`). */
  private readonly links: TimelineLinks<T>;

  /** Stops listening for writes (auto-scheduling) and keys (the bars from the keyboard). */
  private readonly off: () => void;

  constructor(private readonly g: GridCore<T>) {
    this.links = new TimelineLinks(g);
    // auto-scheduling joins every write: the moves it causes are written with it
    const offSchedule = g.events.on('beforeCellValueChange', (e) =>
      schedule(g, e.changes, e.source),
    );
    // the bars from the keyboard (Alt+arrows)
    const offKeys = g.events.on('cellKeyDown', (e) => {
      timelineKey(g, e, e.event);
    });
    this.off = () => {
      offSchedule();
      offKeys();
    };
  }

  /** The first render drew every row with the data as it is. */
  ready(): void {
    this.version = this.g.rows.dataVersion;
  }

  /**
   * After the rows in view were painted (scrolling too): draws them again if the data changed
   * under them, then the arrows between them.
   */
  painted(): void {
    this.follow();
    this.links.draw();
  }

  destroy(): void {
    this.off();
    this.links.destroy();
  }

  private follow(): void {
    const { g } = this;
    const version = g.rows.dataVersion;
    // an open editor would be closed by drawing its row again: wait until it is
    if (version === this.version || g.editing.current) return;
    this.version = version;
    const cols = g.columns.displayed.filter((c) => c.def.renderer === 'timeline' && c.def.timeline);
    if (!cols.length) return;
    const moved = cols.some(
      (col) =>
        !col.def.headerRenderer &&
        drawnRanges.get(col as Column<unknown>) !== rangeKey(rangeOf(g, col), col.width),
    );
    if (moved) g.header.render();
    // the rows drawn before the change (other rows' bars, a parent's summary) follow it;
    // `invalidate` paints again, and this returns at once with the version unchanged
    g.renderer.invalidate();
  }
}

declare module '../../core/modules' {
  interface FeatureServices<T> {
    timeline: TimelineService<T>;
  }
}
