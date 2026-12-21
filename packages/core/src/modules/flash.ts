// gridnova/modules/flash
import type { GridModule } from '../core/modules';
import { CellFlash } from '../ui/CellFlash';

/** Flashing changed cells: `flashChanges`, `ColumnDef.flash`, the `flash` option of `applyTransaction`, `flashCells`. `gridnova` and `gridnova/lite` register it. */
export const flashModule: GridModule<'flash'> = {
  name: 'flash',
  parts: { create: (core) => new CellFlash(core) },
};
