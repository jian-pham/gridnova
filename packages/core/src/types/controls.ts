/** One choice of a drop-down: `value` is a key the grid gives it, `label` what the user reads. */
export interface SelectItem {
  value: string;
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
  focus(): void;
  /** Called when the grid drops the control. */
  destroy?(): void;
}

export type SelectFactory = (params: SelectParams) => SelectControl;

/**
 * Controls the grid builds that an app can replace with its own (its design system's), for
 * every place the grid uses them: cell editors, the filter row, the filter menu and builder,
 * the pager, the row form and the side panel.
 */
export interface GridComponents {
  /** Drop-downs. Default: the grid's own list, themed; see `nativeControls`. */
  select?: SelectFactory;
}
