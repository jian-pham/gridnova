/** One choice of a drop-down: `value` is a key the grid gives it, `label` what the user reads. */
export interface SelectItem {
  /** The key the grid gives the choice; `SelectParams.onChange` gets it back. */
  value: string;
  /** The text the user reads. */
  label: string;
}

/** What the grid asks of a drop-down it builds (an editor, a filter, the pager…). */
export interface SelectParams {
  /** The choices, in order. */
  options: SelectItem[];
  /** The key chosen at first; `''` or a key not in `options` means none. */
  value: string;
  /** Classes the grid styles the control by (e.g. `gn-filter-input gn-filter-select`). */
  className?: string;
  /** Its accessible name, when it has no visible label. */
  label?: string;
  /** The accessible name of a choice whose label is empty (`localeText.blank`). */
  blankLabel?: string;
  /** Call when the user chooses, with the chosen key. */
  onChange(value: string): void;
  /**
   * Where pop-ups go: the grid root, so the theme applies and cells or menus do not clip
   * them.
   */
  container: HTMLElement;
  /**
   * A cell editor: the list opens as it gets the focus, moving through it changes the value,
   * and Enter, Tab and Escape are the grid's (save and move on, cancel). `onChange` means a
   * click picked a choice.
   */
  editor?: boolean;
}

/** A drop-down the grid places and reads. */
export interface SelectControl {
  /** The element placed in the grid. */
  el: HTMLElement;
  /** The chosen key (`''` for none); setting it does not call `onChange`. */
  value: string;
  /** Read-only (the row form's fields the user may not change). Optional for your own. */
  disabled?: boolean;
  /** Replaces the choices; set `value` after. */
  setOptions(options: SelectItem[]): void;
  /** Moves the keyboard focus into the control. */
  focus(): void;
  /** Called when the grid drops the control. */
  destroy?(): void;
}

export type SelectFactory = (params: SelectParams) => SelectControl;

/** A day, a range of days (`mode: 'range'`, from first), or none. */
export type DateValue = Date | [Date, Date] | null;

/** What the grid asks of a date box it builds (the filter row and menu, the builder, the row form). */
export interface DateParams {
  /** The day (or range) shown at first. */
  value: DateValue;
  /**
   * `range`: a span of days, picked as two ends.
   * @defaultValue 'single'
   */
  mode?: 'single' | 'range';
  /** Classes the grid styles the control by (e.g. `gn-input`, `gn-filter-input`). */
  className?: string;
  /** Its accessible name, when it has no visible label. */
  label?: string;
  /** Text shown while the box is empty. */
  placeholder?: string;
  /** Days before `min` or after `max` cannot be picked. */
  min?: Date | null;
  /** The last day that can be picked. */
  max?: Date | null;
  /** A value is required: no way to clear it from the picker. */
  required?: boolean;
  /** The grid's `locale`, `rtl` and `localeText`, for the names and texts the control shows. */
  locale?: string;
  /** The grid's `rtl`: lay the control out right to left. */
  rtl?: boolean;
  /** The grid's `localeText`, for the control's own texts (month names, buttons). */
  localeText?: Readonly<Record<string, string | undefined>>;
  /** Call when the user picks a day or types a valid one; null when the box is emptied. */
  onChange(value: DateValue): void;
  /** Where pop-ups go: the grid root, so the theme applies and nothing clips them. */
  container: HTMLElement;
  /**
   * The filter row: the box keeps whatever is typed (`>2024-01-01`, `a..b | c`), as text the
   * grid reads, and a pick writes `format(value)` into it. `onInput` gets the text after each
   * change, typed or picked. A control that cannot hold text may leave this out and call
   * `onChange` instead: the grid then filters by the picked day or range.
   */
  text?: {
    value: string;
    onInput(text: string): void;
    format(value: Exclude<DateValue, null>): string;
    /** The day or days a text names (`a..b`), for the picker to open on; null when none. */
    days?(text: string): DateValue;
  };
}

/** A date box the grid places and reads. */
export interface DateControl {
  /** The element placed in the grid. */
  el: HTMLElement;
  /** The day or range it holds; setting it does not call `onChange`. */
  value: DateValue;
  /** Read-only (the row form's fields the user may not change). Optional for your own. */
  disabled?: boolean;
  /** Moves the keyboard focus into the control. */
  focus(): void;
  /** Called when the grid drops the control. */
  destroy?(): void;
}

export type DateFactory = (params: DateParams) => DateControl;

/** What the grid asks of a number box it builds (filters, the row form, the pager, dialogs). */
export interface NumberParams {
  /** The number shown at first; null for an empty box. */
  value: number | null;
  /** Classes the grid styles the control by (e.g. `gn-input`, `gn-fm-value`). */
  className?: string;
  /** Its accessible name, when it has no visible label. */
  label?: string;
  /** Text shown while the box is empty. */
  placeholder?: string;
  /** The smallest and largest value; a minus sign can be typed only when `min` is below 0. */
  min?: number;
  /** The largest value. */
  max?: number;
  /**
   * What one step up or down adds (Alt+Up / Alt+Down in the grid's box).
   * @defaultValue 1
   */
  step?: number;
  /** The most digits after the decimal separator; 0 for whole numbers. Default: any. */
  decimals?: number;
  /** The grid's `locale`: its decimal and group separators are typed. */
  locale?: string;
  /** Call when the box holds a new number (null: emptied). */
  onChange(value: number | null): void;
}

/** A number box the grid places and reads. Enter and Escape typed in it reach the grid. */
export interface NumberControl {
  /** The element placed in the grid. */
  el: HTMLElement;
  /** The number it holds (null: empty, or not yet a number); setting it does not call `onChange`. */
  value: number | null;
  /** Read-only. Optional for your own. */
  disabled?: boolean;
  /** Moves the keyboard focus into the control. */
  focus(): void;
  /** Called when the grid drops the control. */
  destroy?(): void;
}

export type NumberFactory = (params: NumberParams) => NumberControl;

/** What the grid asks of a check box it builds (lists of values and columns, options, the row form). */
export interface CheckboxParams {
  /** Ticked at first. */
  checked: boolean;
  /** Neither on nor off: some of what it stands for is ticked (Select all). */
  indeterminate?: boolean;
  /** Classes the grid styles and finds the control by (e.g. `gn-fm-check`). */
  className?: string;
  /** Its accessible name, when no `<label>` around it names it. */
  label?: string;
  /**
   * Only drawn: something around it is the control and says whether it is ticked (the
   * filter popup's date tree). Keep it out of the tab order and away from assistive tech.
   */
  decorative?: boolean;
  /** Call when the user ticks or unticks it. */
  onChange(checked: boolean): void;
}

/** A check box the grid places and reads. */
export interface CheckboxControl {
  /** The element placed in the grid (often inside a `<label>` with the text). */
  el: HTMLElement;
  /** Setting it (or `indeterminate`) does not call `onChange`. */
  checked: boolean;
  /** Neither on nor off (Select all with some items ticked); setting it skips `onChange`. */
  indeterminate: boolean;
  /** Read-only. Optional for your own. */
  disabled?: boolean;
  /** Moves the keyboard focus into the control. */
  focus(): void;
  /** Called when the grid drops the control. */
  destroy?(): void;
}

export type CheckboxFactory = (params: CheckboxParams) => CheckboxControl;

/** What the grid asks of a text box it builds (filters, searches, find, the row form, notes). */
export interface InputParams {
  /** The text shown at first. */
  value: string;
  /**
   * `search`: a search box. `multiline`: a text area (Enter adds a line).
   * @defaultValue 'text'
   */
  kind?: 'text' | 'search' | 'multiline';
  /** Classes the grid styles and finds the control by (e.g. `gn-filter-input`, `gn-input`). */
  className?: string;
  /** Its accessible name, when no `<label>` names it. */
  label?: string;
  /** Text shown while the box is empty. */
  placeholder?: string;
  /** Call after each change of the text, as it is typed. */
  onInput(value: string): void;
}

/**
 * A text box the grid places and reads. Keys typed in it (Enter, Escape, Tab) must reach the
 * grid through `el`: the find bar, the filter popup and the dialogs act on them.
 */
export interface InputControl {
  /** The element placed in the grid. */
  el: HTMLElement;
  /** The text it holds; setting it does not call `onInput`. */
  value: string;
  /** Read-only. Optional for your own. */
  disabled?: boolean;
  /** Moves the keyboard focus into the control. */
  focus(): void;
  /** Selects all the text (the find bar does on open). Optional for your own. */
  select?(): void;
  /** Called when the grid drops the control. */
  destroy?(): void;
}

export type InputFactory = (params: InputParams) => InputControl;

/**
 * Controls the grid builds that an app can replace with its own (its design system's), for
 * every place the grid uses them: cell editors, the filter row, the filter menu and builder,
 * the pager, the row form and the side panel.
 */
export interface GridComponents {
  /** Drop-downs. Default: the grid's own list, themed; see `nativeControls`. */
  select?: SelectFactory;
  /**
   * Date boxes of the filter row, the filter menu and builder, and the row form (cell editors
   * keep `editor`). Default: a text box with the grid's calendar (the editors module), else
   * the browser's date box; see `nativeControls`.
   */
  date?: DateFactory;
  /**
   * Number boxes of the filter popup and builder, the row form, the pager, the column width
   * dialog and the chart's axis range (cell editors keep `editor`). Default: a text box that
   * takes only a number, typed the locale's way; see `nativeControls`.
   */
  number?: NumberFactory;
  /**
   * Check boxes of the filter popup (values, Select all, the date tree), the side panel, the
   * find bar, the chart panel and the row form (the check box editor keeps `editor`; the
   * selection boxes in cells are drawn with `icons`). Default: the browser's check box in the
   * grid's style; `nativeControls` leaves the browser's own look.
   */
  checkbox?: CheckboxFactory;
  /**
   * Text boxes: the filter row (text and number columns), the filter popup's search and values,
   * the builder's values, the side panel's search, the toolbar's search, the ask bar, the find
   * bar, the row form's text fields, the note editor and the chart panel's titles. Not the
   * formula bar, its name box or the row form's lookup field, which work on the caret and
   * selection of the browser's own box, nor a workbook's tab names, which belong to no one
   * grid. Cell editors keep `editor`. Default: the browser's text box in the grid's style.
   */
  input?: InputFactory;
}
