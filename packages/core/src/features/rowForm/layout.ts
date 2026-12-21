import type { RowFormLayout } from '../../types';
import type { Column } from '../../model/ColumnModel';
import { el } from '../../ui/elements';

/** A part of the row form: a titled group, or the fields in no group. */
export interface FormSection<T> {
  title?: string;
  /** Fields per line. */
  columns: number;
  cols: Column<T>[];
}

/** Fields per line: 1 to 4, default 2. */
export function columnsOf(n: number | undefined, fallback = 2): number {
  return n === undefined || !Number.isFinite(n)
    ? fallback
    : Math.max(1, Math.min(4, Math.round(n)));
}

/** Column ids the layout names, in its order (`fields`, then the groups'). */
export function listedIds(layout: RowFormLayout | undefined): Set<string> {
  const ids = new Set<string>(layout?.fields ?? []);
  for (const g of layout?.groups ?? []) for (const id of g.fields) ids.add(id);
  return ids;
}

/**
 * Splits the form's fields into sections: `fields` first gives the order (the rest follow in
 * column order), then each group takes its fields in its own order, and the fields in no group
 * come last. A field is in one section only; unknown ids are skipped.
 */
export function planSections<T>(
  cols: Column<T>[],
  layout: RowFormLayout | undefined,
): FormSection<T>[] {
  const columns = columnsOf(layout?.columns);
  const byId = new Map(cols.map((c) => [c.colId, c]));
  const ordered: Column<T>[] = [];
  const seen = new Set<Column<T>>();
  for (const id of layout?.fields ?? []) {
    const c = byId.get(id);
    if (!c || seen.has(c)) continue;
    ordered.push(c);
    seen.add(c);
  }
  for (const c of cols) if (!seen.has(c)) ordered.push(c);
  if (!layout?.groups?.length) return [{ columns, cols: ordered }];

  const used = new Set<Column<T>>();
  const sections: FormSection<T>[] = layout.groups.map((group) => {
    const inGroup: Column<T>[] = [];
    for (const id of group.fields) {
      const c = byId.get(id);
      if (!c || used.has(c)) continue;
      inGroup.push(c);
      used.add(c);
    }
    return { title: group.title, columns: columnsOf(group.columns, columns), cols: inGroup };
  });
  const rest = ordered.filter((c) => !used.has(c));
  if (rest.length) sections.push({ columns, cols: rest });
  return sections.filter((s) => s.cols.length);
}

/** How many of the section's columns a field takes: its `form.span`, at most all of them. */
export function spanOf<T>(col: Column<T>, columns: number): number {
  const span = (col.def.form || {}).span ?? 1;
  return Math.max(1, Math.min(columns, Math.round(span) || 1));
}

/**
 * The element fields go in for a section. One untitled section is the form body itself
 * (the form looks as before); groups are `<fieldset>`s with a `<legend>`. The number of
 * columns goes in through a custom property, set through the CSSOM (no inline style text).
 */
export function sectionElement<T>(
  body: HTMLElement,
  section: FormSection<T>,
  only: boolean,
): HTMLElement {
  if (only && section.title === undefined) {
    body.style.setProperty('--gn-form-columns', String(section.columns));
    return body;
  }
  body.classList.add('gn-form-grouped');
  // the fields in no group: a plain block, not an unnamed group
  const set =
    section.title !== undefined
      ? el('fieldset', 'gn-form-group', body)
      : el('div', 'gn-form-group gn-form-group-plain', body);
  if (section.title !== undefined)
    el('legend', 'gn-form-group-title', set).textContent = section.title;
  const grid = el('div', 'gn-form-grid', set);
  grid.style.setProperty('--gn-form-columns', String(section.columns));
  return grid;
}
