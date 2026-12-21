// gridnova/modules/row-form: the row form (`openRowForm`, `editType: 'form'`).
import type { GridModule } from '../core/modules';
import { RowForm } from '../features/rowForm/RowForm';

/**
 * The row form: a dialog with one field per column to edit or add a row (`openRowForm`,
 * `editType: 'form'`). `gridnova` and `gridnova/lite` register it.
 */
export const rowFormModule: GridModule<'rowForm'> = {
  name: 'rowForm',
  create: (core) => new RowForm(core),
};
