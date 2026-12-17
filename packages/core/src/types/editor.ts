/* eslint-disable @typescript-eslint/no-explicit-any */
import type { RowData } from './common';
import type { CellParams } from './column';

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
  el: HTMLElement;
  getValue(): any;
  focus(): void;
  destroy?(): void;
}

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
  | 'select'
  | 'multiselect'
  | 'treeselect'
  | 'checkbox'
  | 'combo'
  | 'textarea'
  | 'file'
  | 'rating'
  | 'slider';
