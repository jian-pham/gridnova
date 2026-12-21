// gridnova/modules/pivot: pivot mode, and the server pivot helpers.
import type { GridModule } from '../core/modules';
import { buildPivot } from '../model/pivot';
import { PivotService } from '../services/PivotService';

/** Pivot mode (`pivot` option, `setPivot`). Needed with `gridnova/lite` only. */
export const pivotModule: GridModule<'pivot'> = {
  name: 'pivot',
  parts: { buildPivot, create: (core) => new PivotService(core) },
};

export { serverPivot, serverPivotDrillDown, pivotCellId, PivotCache } from '../model/pivot';
export type { PivotCacheOptions, ServerPivotOptions } from '../model/pivot';
