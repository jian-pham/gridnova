import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
  note?: string;
  vip?: boolean;
  internal?: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}, extra: ColumnDef<Row>[] = []) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name', required: true },
      { field: 'qty', header: 'Qty', type: 'number' },
      { field: 'note', header: 'Note', editor: 'textarea' },
      { field: 'vip', header: 'VIP', type: 'boolean' },
      ...extra,
    ],
    rowData: [{ id: 1, name: 'A', qty: 1, note: 'n1', vip: false }],
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
  return grid;
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const dialog = () => host.querySelector<HTMLDialogElement>('dialog.gn-row-form');
const named = (name: string) => dialog()!.querySelector<HTMLElement>(`[name="${name}"]`)!;

describe('form layout', () => {
  it('orders fields, groups them under titles and sets the fields per line', () => {
    make(
      {
        form: {
          fields: ['qty', 'name'],
          columns: 3,
          groups: [{ title: 'Details', fields: ['note', 'internal'], columns: 1 }],
        },
      },
      [{ field: 'internal', header: 'Internal', hidden: true }],
    );
    void grid.openRowForm(1);
    const d = dialog()!;
    const groups = [...d.querySelectorAll('.gn-form-group')];
    expect(groups).toHaveLength(2);
    expect(groups[0].tagName).toBe('FIELDSET');
    expect(groups[0].querySelector('legend')!.textContent).toBe('Details');
    // a column hidden in the grid shows in the form when the layout lists it
    expect(groups[0].querySelector('[name="internal"]')).not.toBeNull();
    expect(
      (groups[0].querySelector('.gn-form-grid') as HTMLElement).style.getPropertyValue(
        '--gn-form-columns',
      ),
    ).toBe('1');
    // the rest, in the order given, without a title
    expect(groups[1].tagName).toBe('DIV');
    const names = [...groups[1].querySelectorAll('.gn-field-label')].map((l) =>
      l.firstChild?.textContent?.trim(),
    );
    expect(names).toEqual(['Qty', 'Name', 'VIP']);
    expect(d.style.getPropertyValue('--gn-form-columns')).toBe('3');
  });

  it('without a layout the form is as before; a hidden column stays out', () => {
    make({}, [{ field: 'internal', header: 'Internal', hidden: true }]);
    void grid.openRowForm(1);
    const d = dialog()!;
    expect(d.querySelector('.gn-form-group')).toBeNull();
    expect(d.querySelector('[name="internal"]')).toBeNull();
    const body = d.querySelector<HTMLElement>('.gn-form-body')!;
    expect(body.querySelectorAll(':scope > .gn-field')).toHaveLength(4);
    expect(body.style.getPropertyValue('--gn-form-columns')).toBe('2');
  });

  it('keeps a span within the fields per line; openRowForm can take its own layout', () => {
    make({ form: { columns: 3 } }, [{ field: 'internal', header: 'Internal', form: { span: 5 } }]);
    void grid.openRowForm(1);
    let wide = named('internal').closest<HTMLElement>('.gn-field')!;
    expect(wide.dataset.span).toBe('3');
    expect(wide.style.getPropertyValue('--gn-field-span')).toBe('3');
    void grid.openRowForm(1, { layout: { columns: 1 } });
    wide = named('internal').closest<HTMLElement>('.gn-field')!;
    expect(wide.dataset.span).toBeUndefined();
    expect(dialog()!.style.getPropertyValue('--gn-form-columns')).toBe('1');
  });
});
