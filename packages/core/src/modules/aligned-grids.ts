// gridnova/modules/aligned-grids
import type { GridModule } from '../core/modules';
import { AlignService } from '../services/AlignService';

/** Grids whose columns and horizontal scroll follow each other: `alignedGrids`, `setAlignedGrids`. `gridnova` and `gridnova/lite` register it. */
export const alignedGridsModule: GridModule<'alignedGrids'> = {
  name: 'alignedGrids',
  parts: { create: (core) => new AlignService(core) },
};
