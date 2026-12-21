// gridnova/modules/lazy-tree
import type { GridModule } from '../core/modules';
import { TreeLoader } from '../services/TreeLoader';

/** Tree children loaded when a row opens: `treeData.getChildren`, `refreshChildren`. `gridnova` and `gridnova/lite` register it. */
export const lazyTreeModule: GridModule<'lazyTree'> = {
  name: 'lazyTree',
  parts: { create: (core) => new TreeLoader(core) },
};
