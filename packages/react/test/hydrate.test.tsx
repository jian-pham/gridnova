import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridNova, type ReactColumnDef } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Row {
  id: number;
  name: string;
}

const columns: ReactColumnDef<Row>[] = [{ field: 'name', renderer: (p) => <b>{p.value}</b> }];
const rows: Row[] = [{ id: 1, name: 'Ann' }];

let host: HTMLElement;
afterEach(() => host?.remove());

describe('hydration', () => {
  it('hydrates server markup without a mismatch, then starts the grid', async () => {
    const app = <GridNova<Row> columns={columns} rowData={rows} getRowId={(r) => r.id} />;
    host = document.createElement('div');
    host.innerHTML = renderToString(app);
    document.body.appendChild(host);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      hydrateRoot(host, app);
    });
    await act(async () => {});
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(host.querySelector('.gn-host > .gn-root')).not.toBeNull();
    expect(host.querySelector('.gn-cell b')?.textContent).toBe('Ann');
  });
});
