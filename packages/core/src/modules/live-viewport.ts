// gridnova/modules/live-viewport: live values for the rows in view.
import type { GridModule } from '../core/modules';
import { LiveViewport } from '../features/liveViewport/LiveViewport';

/**
 * Live values for the rows in view (`viewportSource`). `gridnova` and `gridnova/lite` register it.
 */
export const liveViewportModule: GridModule<'liveViewport'> = {
  name: 'liveViewport',
  create: (core) => new LiveViewport(core),
};
