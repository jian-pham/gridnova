// gridnova/modules/column-width: the header menu's "Column width…" dialog.
import type { GridModule } from '../core/modules';
import { ColumnWidthDialog } from '../features/columnWidth/ColumnWidthDialog';

/**
 * The header menu's "Column width…" dialog. `gridnova` and `gridnova/lite` register it.
 */
export const columnWidthModule: GridModule<'columnWidth'> = {
  name: 'columnWidth',
  create: (core) => new ColumnWidthDialog(core),
};
