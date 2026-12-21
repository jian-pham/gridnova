// gridnova/modules/group-panel: the group panel.
import type { GridModule } from '../core/modules';
import { GroupPanel } from '../features/groupPanel/GroupPanel';

/**
 * The group panel: drag a header there to group by it (`groupPanel`). `gridnova` and `gridnova/lite` register it.
 */
export const groupPanelModule: GridModule<'groupPanel'> = {
  name: 'groupPanel',
  create: (core) => new GroupPanel(core),
};
