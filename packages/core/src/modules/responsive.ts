// gridnova/modules/responsive
import type { GridModule } from '../core/modules';
import { Adaptive } from '../ui/Adaptive';

/** Columns that hide when the grid gets narrow, shown under their row: `responsive`. `gridnova` and `gridnova/lite` register it. */
export const responsiveModule: GridModule<'responsive'> = {
  name: 'responsive',
  parts: { create: (core) => new Adaptive(core) },
};
