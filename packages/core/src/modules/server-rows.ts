// gridnova/modules/server-rows: rows loaded from a data source, block by block.
import type { GridModule } from '../core/modules';
import { ServerRows } from '../services/ServerRows';

/**
 * The server row model: `dataSource` (rows, groups and tree levels loaded in blocks as they
 * scroll into view), `refreshServerRows`, `applyServerTransaction`. `gridnova` and
 * `gridnova/lite` register it.
 */
export const serverRowsModule: GridModule<'serverRows'> = {
  name: 'serverRows',
  parts: { create: (core) => new ServerRows(core) },
};
