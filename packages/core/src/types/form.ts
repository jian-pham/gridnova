/** A titled group of fields in the row form: a `<fieldset>` with a `<legend>`. */
export interface RowFormGroup {
  /** The group's title (the app's own text: translate it yourself). */
  title: string;
  /** Column ids of the fields in the group, in order. */
  fields: string[];
  /** Fields per line in this group (default: the form's `columns`). */
  columns?: number;
}

/**
 * Layout of the row form (the `form` grid option, or `openRowForm`'s `layout`). Without it the
 * form lists every editable column in column order, two fields per line.
 */
export interface RowFormLayout {
  /**
   * Column ids, in the order their fields come. Columns left out follow in column order
   * (leave a column out of the form with its own `form: false`). A column hidden in the grid
   * (`hidden: true`) shows in the form when it is listed here or in a group: a form-only field.
   */
  fields?: string[];
  /**
   * Groups of fields, each with a title, in order. Fields in no group come after them,
   * without a title.
   */
  groups?: RowFormGroup[];
  /**
   * Fields per line, 1 to 4. A screen narrower than 520 px stacks them in one.
   * @defaultValue 2
   */
  columns?: number;
}

/** Options of `openRowForm`. */
export interface RowFormOptions<T> {
  /** The form's title. Default: the `formAddTitle` or `formEditTitle` text (Add row, Edit row). */
  title?: string;
  /** Starting values for a new row. */
  initial?: Partial<T>;
  /** Column id of the field that gets the keyboard first (default: the first one). */
  focus?: string;
  /** Layout for this form, in place of the grid's `form` option. */
  layout?: RowFormLayout;
}
