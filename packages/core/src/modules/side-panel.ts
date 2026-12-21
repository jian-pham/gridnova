// gridnova/modules/side-panel: the side panel with its columns and filters panels.
import type { GridModule } from '../core/modules';
import { SidePanel } from '../features/sidePanel/SidePanel';

/**
 * The side panel with its columns and filters panels (`sidePanel`, `openSidePanel`). `gridnova` and `gridnova/lite` register it.
 */
export const sidePanelModule: GridModule<'sidePanel'> = {
  name: 'sidePanel',
  create: (core) => new SidePanel(core),
};
