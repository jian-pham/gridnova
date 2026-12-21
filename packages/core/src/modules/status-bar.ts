// gridnova/modules/status-bar: the status bar under the grid.
import type { GridModule } from '../core/modules';
import { StatusBar } from '../features/statusBar/StatusBar';

/**
 * The status bar under the grid: row counts, the values of a range, own panels (`statusBar`), and the question input of `queryAssistant`. `gridnova` and `gridnova/lite` register it.
 */
export const statusBarModule: GridModule<'statusBar'> = {
  name: 'statusBar',
  create: (core) => new StatusBar(core),
};
