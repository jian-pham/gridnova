// gridnova/modules/filter-builder: the filter builder.
import type { GridModule } from '../core/modules';
import { FilterBuilder } from '../features/filterBuilder/FilterBuilder';

/**
 * The filter builder: a dialog for filters across columns joined with AND / OR (`filterBuilder`, `openFilterBuilder`). `setAdvancedFilter` works without it. `gridnova` and `gridnova/lite` register it.
 */
export const filterBuilderModule: GridModule<'filterBuilder'> = {
  name: 'filterBuilder',
  create: (core) => new FilterBuilder(core),
};
