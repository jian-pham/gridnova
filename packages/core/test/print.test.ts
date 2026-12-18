import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  name: string;
  city: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name' },
      { field: 'city' },
      { field: 'qty', type: 'number', aggregate: 'sum' },
    ],
    rowData: [
      { id: 1, name: 'Ann', city: 'Hanoi', qty: 10 },
      { id: 2, name: '<b>Bob</b>', city: 'Hue', qty: 1025 },
      { id: 3, name: 'Cid', city: 'Hanoi', qty: 3 },
    ],
    getRowId: (r) => r.id,
    pagination: true,
    pageSize: 2,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

describe('printing', () => {
  it('builds a page whose header repeats on every printed page', () => {
    grid = make();
    const html = grid.getPrintHtml({ title: 'Orders', orientation: 'landscape' });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.title).toBe('Orders');
    expect(html).toContain('thead { display: table-header-group; }');
    expect(html).toContain('landscape');
    const heads = [...doc.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(heads).toEqual(['Name', 'city', 'qty']);
    // every page of rows, text escaped
    const names = [...doc.querySelectorAll('tbody tr')].map(
      (tr) => tr.firstElementChild!.textContent,
    );
    expect(names).toContain('<b>Bob</b>');
    expect(names.filter((n) => ['Ann', '<b>Bob</b>', 'Cid'].includes(n!))).toHaveLength(3);
    expect(doc.querySelector('tbody b')).toBeNull();
    expect(doc.body.textContent).toContain('1,038'); // the total row
  });

  it('prints through a hidden frame and removes it afterwards', async () => {
    vi.useFakeTimers();
    grid = make();
    // jsdom cannot print: stub the frame window's print as soon as the frame is added
    const printed = vi.fn();
    const append = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation(<N extends Node>(node: N): N => {
      append(node);
      if (node instanceof HTMLIFrameElement && node.contentWindow) {
        node.contentWindow.print = printed;
        node.contentWindow.focus = () => {};
      }
      return node;
    });
    const done = grid.print({ title: 'Orders' });
    expect(printed).toHaveBeenCalledTimes(1);
    const frame = document.querySelector<HTMLIFrameElement>('iframe[aria-hidden]')!;
    expect(frame).not.toBeNull();
    expect(frame.contentDocument!.querySelector('h1')!.textContent).toBe('Orders');
    frame.contentWindow!.dispatchEvent(new Event('afterprint'));
    await vi.runAllTimersAsync();
    await done;
    expect(document.querySelector('iframe[aria-hidden]')).toBeNull();
    vi.useRealTimers();
  });

  it('holds no inline style attribute: tree indents are classes in its stylesheet', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
      rowData: [
        {
          id: 1,
          name: 'Root',
          city: '',
          qty: 1,
          children: [{ id: 2, name: 'Leaf', city: '', qty: 2 }],
        },
      ] as unknown as Row[],
      getRowId: (r: Row) => r.id,
      treeData: { childrenField: 'children', defaultExpanded: true },
    } as never);
    const html = grid.getPrintHtml();
    expect(html).not.toContain('style=');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const leaf = [...doc.querySelectorAll('td')].find((td) => td.textContent === 'Leaf')!;
    const cls = [...leaf.classList].find((c) => c.startsWith('i-'))!;
    expect(cls).toBeTruthy();
    expect(doc.querySelector('style')!.textContent).toContain(`.${cls} { padding-left:`);
  });

  it('styles the frame without a <style> element where stylesheets can be constructed', () => {
    vi.useFakeTimers();
    grid = make();
    let frame: HTMLIFrameElement | undefined;
    const append = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation(<N extends Node>(node: N): N => {
      append(node);
      if (node instanceof HTMLIFrameElement && node.contentWindow) {
        frame = node;
        const win = node.contentWindow as Window & { CSSStyleSheet: unknown };
        node.contentWindow.print = () => {};
        node.contentWindow.focus = () => {};
        // jsdom has no constructable stylesheets: a stand-in that keeps the text
        win.CSSStyleSheet = class {
          text = '';
          replaceSync(css: string) {
            this.text = css;
          }
        };
        Object.defineProperty(node.contentDocument!, 'adoptedStyleSheets', {
          value: [],
          writable: true,
          configurable: true,
        });
      }
      return node;
    });
    void grid.print({ title: 'Orders' });
    const doc = frame!.contentDocument! as Document & {
      adoptedStyleSheets: Array<{ text: string }>;
    };
    expect(doc.querySelector('style')).toBeNull();
    expect(doc.adoptedStyleSheets).toHaveLength(1);
    expect(doc.adoptedStyleSheets[0].text).toContain('thead { display: table-header-group; }');
    expect(doc.querySelector('h1')!.textContent).toBe('Orders');
    vi.useRealTimers();
  });

  it('gives the fallback <style> the cspNonce', () => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'name' }],
      rowData: [{ id: 1, name: 'Ann', city: '', qty: 1 }],
      cspNonce: 'n0nce',
    });
    let frame: HTMLIFrameElement | undefined;
    const append = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation(<N extends Node>(node: N): N => {
      append(node);
      if (node instanceof HTMLIFrameElement && node.contentWindow) {
        frame = node;
        node.contentWindow.print = () => {};
        node.contentWindow.focus = () => {};
      }
      return node;
    });
    void grid.print();
    const style = frame!.contentDocument!.querySelector('style')!;
    expect(style.nonce).toBe('n0nce');
    expect(style.textContent).toContain('@page');
    vi.useRealTimers();
  });
});
