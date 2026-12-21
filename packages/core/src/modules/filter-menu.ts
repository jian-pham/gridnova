// gridnova/modules/filter-menu: the filter popup of a column.
import type { GridModule } from '../core/modules';
import { FilterMenu } from '../features/filterMenu/FilterMenu';

/**
 * The filter popup of a column: conditions and a list of values (`filterMenu`, `openFilterMenu`). The filter row and `setFilter` work without it. `gridnova` and `gridnova/lite` register it.
 */
export const filterMenuModule: GridModule<'filterMenu'> = {
  name: 'filterMenu',
  create: (core) => new FilterMenu(core),
};
