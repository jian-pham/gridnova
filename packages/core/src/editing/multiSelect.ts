import type { CellEditor, EditorFactory, RowData, SelectOption } from '../types';
import { PopupList } from '../ui/Select';
import { textOf } from '../ui/texts';
import { createTag, tagValues } from '../ui/renderers/tags';

/** Options of `multiSelectEditor`. */
export interface MultiSelectEditorOptions {
  /** Most values a cell may hold; past it the other lines are disabled. Default: no limit. */
  max?: number;
  /**
   * A text box that narrows the list as you type.
   * @defaultValue true
   */
  search?: boolean;
  /**
   * Enter on text no option matches adds the text as a value.
   * @defaultValue false
   */
  creatable?: boolean;
  /** Colours by value for the chips, as in `tagsRenderer`. */
  colors?: Record<string, string>;
}

/** Most options the list shows at once; typing narrows the rest. */
const LIST_LIMIT = 200;

/**
 * A list whose lines are chosen or not (`aria-selected`, a check mark), any number at once.
 * `PopupList` marks the active line `aria-selected`; here that names the chosen ones and the
 * active line is `gn-active` with `aria-activedescendant` only.
 */
class CheckList extends PopupList {
  isChosen: (i: number) => boolean = () => false;
  isBlocked: (i: number) => boolean = () => false;

  constructor(container: HTMLElement, owner: HTMLElement, onPick: (i: number) => void) {
    super(container, owner, onPick, 'gn-ms-list');
    this.el.setAttribute('aria-multiselectable', 'true');
    // a press on the list's padding or scroll bar would take the focus from the box
    this.el.addEventListener('mousedown', (e) => e.preventDefault());
  }

  override setActive(i: number): void {
    super.setActive(i);
    this.el.querySelectorAll('.gn-list-option').forEach((item, j) => {
      const on = this.isChosen(j);
      item.classList.toggle('gn-checked', on);
      item.setAttribute('aria-selected', String(on));
      const blocked = !on && this.isBlocked(j);
      item.classList.toggle('gn-disabled', blocked);
      if (blocked) item.setAttribute('aria-disabled', 'true');
      else item.removeAttribute('aria-disabled');
    });
  }
}

/**
 * An editor of several values: chips of the chosen ones and a text box over a list of the
 * column's options (the row's, when `options` is a function), each line checked or not.
 *
 * - The list opens with the editor. Arrows move in it; Space (on an empty box, or after the
 *   arrows) or a click checks or unchecks a line and keeps it open.
 * - Typed text narrows the list; Enter then checks the matching line and clears the box. With
 *   `creatable`, Enter on text no option matches adds it as a value.
 * - Backspace on an empty box removes the last chip; ArrowLeft there goes to the chips, where
 *   Backspace / Delete remove one and the arrows move. Each chip has a × button too.
 * - Enter on an empty box, Tab and Escape go on to the grid (save, save and move, cancel).
 *
 * The value is an array in the order of the options, values not among them (created ones)
 * after them in the order they were added; no value is `null`. Untouched, the cell keeps its
 * value as it was (an array, a comma-separated text…).
 */
export function multiSelectEditor<T = RowData>(
  options: MultiSelectEditorOptions = {},
): EditorFactory<T> {
  const { max, search = true, creatable = false, colors } = options;
  return (p): CellEditor => {
    const col = p.column;
    const api = p.api;
    const opts: SelectOption[] = col.optionsFor(p.row);
    const start = tagValues(p.value, col, p.row);
    let chosen = [...start];

    const wrap = document.createElement('div');
    wrap.className = 'gn-editor gn-editor-multiselect';
    const chips = document.createElement('div');
    chips.className = 'gn-ms-chips';
    const box = document.createElement('input');
    box.className = 'gn-ms-input';
    box.setAttribute('role', 'combobox');
    box.setAttribute('aria-autocomplete', 'list');
    box.setAttribute('aria-expanded', 'false');
    box.setAttribute('aria-label', col.header || col.colId);
    box.readOnly = !search && !creatable;
    box.value = search || creatable ? (p.initialKey ?? '') : '';
    chips.appendChild(box);
    wrap.appendChild(chips);

    const has = (v: unknown) => chosen.some((c) => c === v);
    const full = () => max !== undefined && chosen.length >= max;

    let shown: SelectOption[] = [];
    const list = new CheckList(api.elements?.root ?? document.body, box, (i) => {
      toggle(shown[i]?.value);
      list.setActive(i);
    });
    list.isChosen = (i) => has(shown[i]?.value);
    list.isBlocked = () => full();

    const isRtl = () => getComputedStyle(wrap).direction === 'rtl';
    const lastChip = () => [...chips.querySelectorAll<HTMLElement>('.gn-ms-chip')].pop();

    /** Whether Space checks a line: an empty box, or a line reached with the arrows. */
    let navigated = false;

    const drawChips = () => {
      chips.querySelectorAll('.gn-ms-chip').forEach((c) => c.remove());
      chosen.forEach((v, i) => {
        const chip = createTag(v, col, p.row, colors);
        chip.classList.add('gn-ms-chip');
        chip.tabIndex = -1;
        chip.dataset.index = String(i);
        const label = col.labelOf(v, p.row);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'gn-tag-remove';
        remove.tabIndex = -1;
        remove.setAttribute('aria-label', textOf(api, 'tagsRemove', 'Remove {label}', { label }));
        remove.addEventListener('click', () => removeAt(i, false));
        chip.appendChild(remove);
        // the focus stays in the box (or on the chip the keyboard is on)
        chip.addEventListener('mousedown', (e) => e.preventDefault());
        chips.insertBefore(chip, box);
      });
      box.placeholder = chosen.length ? '' : textOf(api, 'multiSelectPlaceholder', 'Choose…');
    };

    /** Lists the options the box's text matches. */
    const filter = () => {
      const q = search ? box.value.trim().toLowerCase() : '';
      shown = (q ? opts.filter((o) => o.label.toLowerCase().includes(q)) : opts).slice(
        0,
        LIST_LIMIT,
      );
      // typed text marks the first match, unless Enter may create the text instead
      const keep = list.active >= 0 && list.active < shown.length ? list.active : -1;
      list.render(
        shown.map((o) => ({ label: o.label })),
        q ? (creatable ? -1 : 0) : keep,
        'gn-ms-option',
      );
      if (document.activeElement === box) list.show(wrap);
      else list.hide();
    };

    /** The chips changed: the editor may be taller, the list moves with it. */
    const changed = () => {
      drawChips();
      list.setActive(list.active);
      if (list.open) list.show(wrap);
    };

    function toggle(v: unknown) {
      if (v === undefined) return;
      if (has(v)) chosen = chosen.filter((c) => c !== v);
      else if (!full()) chosen.push(v);
      else return;
      changed();
    }

    /** Removes chip `i`; `keys`: from the keyboard on the chips, which moves to a neighbour. */
    function removeAt(i: number, keys: boolean) {
      chosen.splice(i, 1);
      changed();
      if (!keys) return;
      const next =
        chips.querySelectorAll<HTMLElement>('.gn-ms-chip')[Math.min(i, chosen.length - 1)];
      (next ?? box).focus();
    }

    /** Enter with text in the box: checks what it names, or adds it. False: nothing to do. */
    const enterText = (): boolean => {
      const text = box.value.trim();
      if (!text) return false;
      const lower = text.toLowerCase();
      const named = opts.find((o) => o.label.toLowerCase() === lower);
      const line = list.active >= 0 ? shown[list.active] : undefined;
      const hit = named ?? line;
      if (hit) {
        if (!has(hit.value)) toggle(hit.value);
      } else if (creatable) {
        if (!has(text) && !full()) {
          chosen.push(text);
          changed();
        }
      } else return false;
      box.value = '';
      navigated = false;
      filter();
      return true;
    };

    box.addEventListener('input', () => {
      navigated = false;
      filter();
    });
    box.addEventListener('focus', filter);
    // full-row editing keeps the editor while the user is in other cells
    box.addEventListener('blur', () => list.hide());
    box.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const { key } = e;
      const caretAtStart = box.selectionStart === 0 && box.selectionEnd === 0;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        if (!list.open) filter();
        list.setActive(list.active + (key === 'ArrowDown' ? 1 : -1));
        navigated = true;
      } else if (key === ' ' && list.open && list.active >= 0 && (!box.value || navigated)) {
        toggle(shown[list.active]?.value);
      } else if (key === 'Enter' && !e.altKey && enterText()) {
        // done in the editor: not the grid's Enter
      } else if (key === 'Backspace' && !box.value && chosen.length) {
        removeAt(chosen.length - 1, false);
      } else if (key === (isRtl() ? 'ArrowRight' : 'ArrowLeft') && caretAtStart && chosen.length) {
        lastChip()?.focus();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    });

    // the keyboard on a chip: remove it, or move along the chips and back to the box
    chips.addEventListener('keydown', (e) => {
      const chip = (e.target as HTMLElement).closest<HTMLElement>('.gn-ms-chip');
      if (!chip || e.target === box) return;
      const i = Number(chip.dataset.index);
      const all = chips.querySelectorAll<HTMLElement>('.gn-ms-chip');
      const back = isRtl() ? 'ArrowRight' : 'ArrowLeft';
      const forth = isRtl() ? 'ArrowLeft' : 'ArrowRight';
      if (e.key === 'Backspace' || e.key === 'Delete') removeAt(i, true);
      else if (e.key === back) all[Math.max(0, i - 1)]?.focus();
      else if (e.key === forth) (all[i + 1] ?? box).focus();
      else if (e.key === 'Home') all[0]?.focus();
      else if (e.key === 'End') box.focus();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });

    // a press on the editor's empty space goes to the box
    wrap.addEventListener('mousedown', (e) => {
      if (e.target === box) return;
      e.preventDefault();
      if (!(e.target as HTMLElement).closest('.gn-ms-chip')) box.focus();
    });

    drawChips();

    /** Whether the chosen values are those the cell started with. */
    const untouched = () =>
      chosen.length === start.length && chosen.every((v, i) => v === start[i]);

    return {
      el: wrap,
      focus() {
        box.focus();
        const len = box.value.length;
        box.setSelectionRange(len, len);
        filter();
      },
      getValue() {
        if (untouched()) return p.value;
        if (!chosen.length) return null;
        // the options' order; values outside them after, as added
        const inOptions = opts.filter((o) => has(o.value)).map((o) => o.value);
        const others = chosen.filter((v) => !opts.some((o) => o.value === v));
        return [...inOptions, ...others];
      },
      destroy: () => list.destroy(),
    };
  };
}
