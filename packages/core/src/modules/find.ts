// gridnova/modules/find: find and replace.
import type { GridModule } from '../core/modules';
import { FindBar } from '../features/find/FindBar';

/**
 * Find and replace: the find bar (Ctrl+F, Ctrl+H, `findBar`), `openFind`, `find`, `findNext`, `replace`. `gridnova` and `gridnova/lite` register it.
 */
export const findModule: GridModule<'find'> = {
  name: 'find',
  create: (core) => new FindBar(core),
};
