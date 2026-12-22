import type { RowData } from './common';
import type { CellParams } from './column';

/** What an editor factory receives: the cell's `CellParams` and the means to close it. */
export interface EditorParams<T = RowData> extends CellParams<T> {
  /** The key that started the edit, when the user typed into the cell. */
  initialKey?: string;
  /** Call to commit the value and close the editor. */
  commit: () => void;
  /** Call to cancel and close the editor. */
  cancel: () => void;
}

/** A cell editor: an element placed over the cell, and how to read its value. */
export interface CellEditor {
  /** The editor's root element. The grid places it over the cell and removes it on close. */
  el: HTMLElement;
  /**
   * The edited value, read when the edit commits. It is checked against the column's
   * `required`, `rules` and `validator` before it is written.
   */
  getValue(): unknown;
  /** Moves the keyboard focus into the editor: on open, and again when a value is refused. */
  focus(): void;
  /** Optional cleanup when the editor closes (commit or cancel), before `el` is removed. */
  destroy?(): void;
}

/**
 * Makes a cell editor for one edit. Give it as a column's `editor`, or register it by name with
 * `registerEditor`. Call `params.commit()` or `params.cancel()` to close the editor early.
 */
export type EditorFactory<T = RowData> = (params: EditorParams<T>) => CellEditor;

/**
 * Built-in editors. `combo` is a text box that filters the column's `options` as you type
 * (for long lists); `textarea` edits text over several lines (Alt+Enter or Shift+Enter for a
 * new line, Enter to finish).
 */
export type BuiltinEditor =
  | 'text'
  | 'number'
  | 'date'
  | 'datetime'
  | 'daterange'
  | 'time'
  | 'select'
  | 'multiselect'
  | 'treeselect'
  | 'checkbox'
  | 'combo'
  | 'textarea'
  | 'file'
  | 'rating'
  | 'slider';
