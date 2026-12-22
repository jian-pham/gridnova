/**
 * The grid's own keyboard actions, which `keyBindings` can move to other keys or turn off.
 * Moving (arrows, Tab, Home / End, PageUp / PageDown), Enter, Escape and Space are not
 * actions: they stay where they are (take a key over with `registerShortcut`).
 * `widenColumn` and `narrowColumn` work on a column header the keyboard is on;
 * `groupEarlier`, `groupLater` and `ungroup` on a chip of the group panel; the
 * others on the cells.
 */
export type KeyAction =
  | 'undo'
  | 'redo'
  | 'selectAll'
  | 'find'
  | 'replace'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'clear'
  | 'edit'
  | 'smartPaste'
  | 'widenColumn'
  | 'narrowColumn'
  | 'fillDown'
  | 'fillRight'
  | 'fillSeries'
  | 'moveRowsUp'
  | 'moveRowsDown'
  | 'openLink'
  | 'groupEarlier'
  | 'groupLater'
  | 'ungroup';

/**
 * A key combination: modifiers and a key joined with `+`, e.g. `'Mod+Shift+F'`, `'Alt+Delete'`,
 * `'F2'`. `Mod` is Ctrl, or Cmd on a Mac (either one is accepted). Other modifiers: `Ctrl`,
 * `Meta` (`Cmd`), `Alt` (`Option`), `Shift`. The key is a `KeyboardEvent.key` name, any case:
 * a letter, `Enter`, `Escape`, `Delete`, `ArrowUp`, `F5`, `Space`, `Plus` for `+`.
 * Modifiers must match exactly: `'Mod+Z'` does not fire on Ctrl+Shift+Z.
 */
export type KeyCombo = string;

/** New keys for the grid's actions: one combo, several, or null (or `[]`) to turn it off. */
export type KeyBindings = Partial<Record<KeyAction, KeyCombo | KeyCombo[] | null>>;

/**
 * Runs when its keys are pressed while the grid has the keyboard (inside an editor or the find
 * bar only when registered with `inEditors`), before the grid's own actions. The key's default is prevented; return false to
 * leave the key to the grid as if the shortcut did not exist.
 */
export type ShortcutHandler = (event: KeyboardEvent) => boolean | void;

/** The third argument of `grid.registerShortcut`. */
export interface ShortcutOptions {
  /**
   * Also fire while a cell editor (cell or full-row editing) or the find bar has the keyboard,
   * before the editor's own keys. The editor stays open: the handler can read
   * `grid.isEditing` and commit with `grid.stopEditing()` itself.
   * @defaultValue false
   */
  inEditors?: boolean;
}
