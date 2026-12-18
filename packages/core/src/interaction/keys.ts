import type { KeyAction, KeyBindings, KeyCombo } from '../types';
import type { GridCore } from '../core/GridCore';

/** The keys of the grid's actions when `keyBindings` does not change them. */
export const DEFAULT_KEY_BINDINGS: Readonly<Record<KeyAction, readonly KeyCombo[]>> = {
  undo: ['Mod+Z'],
  redo: ['Mod+Y', 'Mod+Shift+Z'],
  selectAll: ['Mod+A'],
  find: ['Mod+F'],
  replace: ['Mod+H'],
  copy: ['Mod+C'],
  cut: ['Mod+X'],
  paste: ['Mod+V'],
  clear: ['Delete', 'Backspace'],
  edit: ['F2'],
  // with the `smartPaste` option only
  smartPaste: ['Mod+Shift+V'],
  // on a column header (Shift: a larger step); right to left mirrors the arrows
  widenColumn: ['Alt+ArrowRight', 'Alt+Shift+ArrowRight'],
  narrowColumn: ['Alt+ArrowLeft', 'Alt+Shift+ArrowLeft'],
  // in spreadsheet mode only, as in Excel
  fillDown: ['Mod+D'],
  fillRight: ['Mod+R'],
  // the fill handle's work over the range: no keys unless given (Ctrl+E, say)
  fillSeries: [],
  // row drag by keys: with a `rowDrag` column only (else Shift extends the range as before)
  moveRowsUp: ['Alt+Shift+ArrowUp'],
  moveRowsDown: ['Alt+Shift+ArrowDown'],
  // on a link cell (`renderer: 'link'`, HYPERLINK) only: elsewhere Ctrl+Enter stays as it was
  openLink: ['Mod+Enter'],
  // on a chip of the group panel; right to left mirrors the arrows
  groupEarlier: ['Alt+ArrowLeft'],
  groupLater: ['Alt+ArrowRight'],
  ungroup: ['Delete', 'Backspace'],
};

/** The actions of a column header and of the group panel; the cells do not take their keys. */
const HEADER_ACTIONS: ReadonlySet<KeyAction> = new Set([
  'widenColumn',
  'narrowColumn',
  'groupEarlier',
  'groupLater',
  'ungroup',
]);

/** Every cell action, in the order a key is tried against them. */
export const KEY_ACTIONS = (Object.keys(DEFAULT_KEY_BINDINGS) as KeyAction[]).filter(
  (a) => !HEADER_ACTIONS.has(a),
);

/** A parsed `KeyCombo`. */
export interface ParsedCombo {
  /** Lower-case `KeyboardEvent.key`. */
  key: string;
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  del: 'delete',
  space: ' ',
  spacebar: ' ',
  plus: '+',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  return: 'enter',
};

const parsed = new Map<string, ParsedCombo | null>();

/** Parses `'Mod+Shift+F'`; null (with a warning) for a combo it cannot read. */
export function parseCombo(text: KeyCombo): ParsedCombo | null {
  const known = parsed.get(text);
  if (known !== undefined) return known;
  // 'Mod++' and 'Plus' both mean the + key
  const parts = text.replace(/\+\+$/, '+plus').split('+');
  const out: ParsedCombo = {
    key: '',
    mod: false,
    ctrl: false,
    meta: false,
    alt: false,
    shift: false,
  };
  let ok = parts.length > 0;
  parts.forEach((raw, i) => {
    const part = raw.trim().toLowerCase();
    if (i === parts.length - 1) {
      out.key = KEY_ALIASES[part] ?? part;
      ok &&= !!out.key;
      return;
    }
    if (part === 'mod') out.mod = true;
    else if (part === 'ctrl' || part === 'control') out.ctrl = true;
    else if (part === 'meta' || part === 'cmd' || part === 'command') out.meta = true;
    else if (part === 'alt' || part === 'option') out.alt = true;
    else if (part === 'shift') out.shift = true;
    else ok = false;
  });
  const result = ok ? out : null;
  if (!result) console.warn(`[gridnova] cannot read the key combination "${text}"`);
  parsed.set(text, result);
  return result;
}

/** True when the event is exactly this combination. */
export function matchesCombo(e: KeyboardEvent, c: ParsedCombo): boolean {
  if (c.mod) {
    if (!e.ctrlKey && !e.metaKey) return false;
    if ((c.ctrl && !e.ctrlKey) || (c.meta && !e.metaKey)) return false;
  } else if (e.ctrlKey !== c.ctrl || e.metaKey !== c.meta) return false;
  if (e.altKey !== c.alt || e.shiftKey !== c.shift) return false;
  const key = e.key?.toLowerCase();
  if (key === c.key) return true;
  // Alt and Shift change what a letter or digit key types (Alt+F is "ƒ" on a Mac): use its place
  if (c.key.length === 1 && e.code) {
    if (/[a-z]/.test(c.key)) return e.code === `Key${c.key.toUpperCase()}`;
    if (/[0-9]/.test(c.key)) return e.code === `Digit${c.key}`;
  }
  return false;
}

/** True when the event is one of the combinations. */
export function matchesAny(e: KeyboardEvent, combos: readonly KeyCombo[]): boolean {
  for (const text of combos) {
    const c = parseCombo(text);
    if (c && matchesCombo(e, c)) return true;
  }
  return false;
}

/** The keys of an action: from `keyBindings`, else the default. */
export function keysOf(bindings: KeyBindings | undefined, action: KeyAction): readonly KeyCombo[] {
  const keys = bindings?.[action];
  if (keys === undefined) return DEFAULT_KEY_BINDINGS[action];
  if (keys === null) return [];
  return typeof keys === 'string' ? [keys] : keys;
}

/** The first action whose keys this event is. */
export function actionFor(e: KeyboardEvent, bindings: KeyBindings | undefined): KeyAction | null {
  for (const action of KEY_ACTIONS) if (matchesAny(e, keysOf(bindings, action))) return action;
  return null;
}

/**
 * Runs the first `registerShortcut` handler for this key; `inEditor`: the key was pressed in a
 * cell editor or the find bar, where only shortcuts registered with `inEditors` run. True when
 * a handler took the key (its default is then prevented).
 */
export function runShortcut<T>(g: GridCore<T>, e: KeyboardEvent, inEditor: boolean): boolean {
  if (inEditor && e.isComposing) return false; // typing through an IME
  for (const s of [...g.registry.shortcuts]) {
    if (inEditor && !s.inEditors) continue;
    if (!matchesAny(e, s.keys)) continue;
    if (s.handler(e) === false) return false;
    e.preventDefault();
    return true;
  }
  return false;
}
