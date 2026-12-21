import type { CellEditor, OptionList, RowNode } from '../../types';
import type { GridApi } from '../../api/Grid';
import type { Column } from '../../model/ColumnModel';
import type { GridCore } from '../../core/GridCore';
import { editorFor } from '../../editing/editors';
import { el } from '../../ui/elements';

/**
 * Editors the form draws its own field for, as it always did: a text box, the number box, a
 * drop-down, a check box, the date box. Any other editor a column names (`multiselect`,
 * `textarea`, `rating`, a registered one, a factory) is put in the form as it is in the cell.
 */
const FORM_OWN = new Set(['text', 'number', 'select', 'checkbox', 'combo', 'date']);

/** Whether the form uses the column's own editor for its field. */
export function usesColumnEditor<T>(col: Column<T>): boolean {
  const e = col.def.editor;
  if (e === undefined || col.def.lookup) return false;
  return typeof e === 'function' || !FORM_OWN.has(e);
}

/**
 * The grid's api with its `elements.root` swapped for the dialog: editors put their pop-ups
 * (lists, calendars) in the root, and the grid's root is under the modal dialog's backdrop.
 */
function apiIn<T>(api: GridApi<T>, root: HTMLElement): GridApi<T> {
  return Object.create(api, {
    elements: { get: () => ({ ...api.elements, root }) },
  }) as GridApi<T>;
}

/** Gives every control inside a name, as the cell editors get (`nameControls`). */
function nameControls(root: HTMLElement, name: string): void {
  const controls = root.matches('input, select, textarea, [tabindex]')
    ? [root]
    : [...root.querySelectorAll<HTMLElement>('input, select, textarea')];
  for (const c of controls) {
    if (c.hasAttribute('aria-label') || c.hasAttribute('aria-labelledby')) continue;
    if ((c as HTMLInputElement).type === 'hidden') continue;
    c.setAttribute('aria-label', name);
  }
}

export interface EditorField {
  /** What gets the keyboard, and the `aria-invalid` mark. */
  input: HTMLElement;
  read: () => unknown;
  focus: () => void;
  refresh?: () => void;
  dispose: () => void;
  /** Marks the controls inside invalid (or not) and points them at the message. */
  mark: (invalid: boolean, describedBy: string) => void;
}

/**
 * A field holding the column's own editor, built with the draft row as its row (so lists that
 * depend on other fields follow the form). An editor that "commits" (a pick in a list) tells
 * the form a value changed; one that "cancels" leaves the field as it is. With `options` as a
 * function the editor is built again when the list for the draft changes.
 */
export function editorField<T>(
  g: GridCore<T>,
  parent: HTMLElement,
  col: Column<T>,
  draft: T,
  node: RowNode<T> | null,
  dialog: HTMLElement,
  initialKey?: string,
): EditorField {
  const box = el('div', 'gn-field-editor', parent);
  const api = apiIn(g.api as GridApi<T>, dialog);
  // a new row has no node yet: the editors get one over the draft
  const target =
    node ?? ({ id: '', data: draft, level: 0, state: 'added' } as unknown as RowNode<T>);
  const rowIndex = node ? g.display.rows.indexOf(node) : -1;
  let editor: CellEditor;
  const build = (value: unknown, key?: string) => {
    editor = editorFor(
      {
        value,
        row: draft,
        node: target,
        column: col,
        rowIndex,
        api,
        initialKey: key,
        commit: () => box.dispatchEvent(new Event('change', { bubbles: true })),
        cancel: () => {},
      },
      g.registry.editors,
    );
    editor.el.classList.add('gn-form-editor');
    nameControls(editor.el, col.header);
    box.replaceChildren(editor.el);
  };
  build(col.getRaw(draft), initialKey);

  let list: OptionList | null | undefined =
    typeof col.def.options === 'function' ? col.optionsFor(draft) : undefined;
  const refresh =
    typeof col.def.options === 'function'
      ? () => {
          const next = col.optionsFor(draft);
          if (next === list) return;
          list = next;
          const had = box.contains(document.activeElement);
          const value = editor.getValue();
          editor.destroy?.();
          build(value);
          if (had) editor.focus();
        }
      : undefined;

  const controls = () => {
    const e = editor.el;
    const inner = [...e.querySelectorAll<HTMLElement>('input, select, textarea, [role="slider"]')];
    return e.matches('input, select, textarea, [tabindex]') ? [e, ...inner] : inner;
  };
  return {
    get input() {
      return controls()[0] ?? editor.el;
    },
    read: () => editor.getValue(),
    focus: () => editor.focus(),
    refresh,
    dispose: () => editor.destroy?.(),
    mark: (invalid, describedBy) => {
      editor.el.classList.toggle('gn-invalid', invalid);
      for (const c of controls()) {
        c.setAttribute('aria-invalid', String(invalid));
        c.setAttribute('aria-describedby', describedBy);
      }
    },
  };
}
