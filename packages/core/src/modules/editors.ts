// gridnova/modules/editors: the calendar and the rich editors.
import type { GridModule } from '../core/modules';
import { richEditors } from '../editing/richEditors';

/**
 * The calendar for `date` columns (without it they edit with the browser's date input) and the
 * editors `datetime`, `daterange`, `multiselect`, `treeselect`, `file`, `rating` and
 * `slider`. `gridnova` and `gridnova/lite` register it.
 */
export const editorsModule: GridModule<'editors'> = {
  name: 'editors',
  contributes: { editors: richEditors },
};
