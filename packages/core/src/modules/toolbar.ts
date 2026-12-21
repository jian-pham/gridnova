// gridnova/modules/toolbar: the toolbar above the grid.
import type { GridModule } from '../core/modules';
import { Toolbar } from '../features/toolbar/Toolbar';

/**
 * The toolbar above the grid (`toolbar`). `gridnova` and `gridnova/lite` register it.
 */
export const toolbarModule: GridModule<'toolbar'> = {
  name: 'toolbar',
  create: (core) => new Toolbar(core),
};
