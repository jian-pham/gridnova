// gridnova/modules/renderers: the renderers known by name.
import type { GridModule } from '../core/modules';
import { namedRenderers } from '../ui/renderers/named';

/**
 * The renderers `rating`, `progress`, `image`, `avatar`, `tags`, `file` and `treeselect`,
 * by name (`renderer: 'rating'`), and the chips and stars of multi select, rating and file
 * columns. `sparkline` and `bar` need no module. `gridnova` and `gridnova/lite` register it.
 */
export const renderersModule: GridModule<'renderers'> = {
  name: 'renderers',
  contributes: { renderers: namedRenderers },
};
