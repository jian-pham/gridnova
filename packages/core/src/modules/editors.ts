// gridnova/modules/editors: the calendar and the rich editors.
import type { GridModule } from '../core/modules';
import { richEditors } from '../editing/richEditors';
import { calendarDate } from '../ui/DateField';

/**
 * The calendar for `date` columns (without it they edit with the browser's date input) and the
 * editors `datetime`, `daterange`, `time`, `multiselect`, `treeselect`, `file`, `rating` and
 * `slider`. The date boxes of the filter row, filter menu and builder, and row form use the
 * same calendar (`components.date` replaces them). `gridnova` and `gridnova/lite` register it.
 */
export const editorsModule: GridModule<'editors'> = {
  name: 'editors',
  contributes: { editors: richEditors, controls: { date: calendarDate } },
};
