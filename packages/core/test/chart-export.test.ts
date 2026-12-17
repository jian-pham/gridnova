import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ExportChart, type Grid } from '../src';
import { buildPdf } from '../src/export/pdf/pdf';

interface Row {
  id: number;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'Ann', qty: 3 },
      { id: 2, name: 'Bob', qty: 10 },
    ],
    getRowId: (r) => r.id,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

/** A PNG header of the given size: enough for the type and size checks. */
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

/**
 * A chart that draws on a stand-in canvas (jsdom has no canvas): 2× pixels of a 30 × 20 chart,
 * all mid grey.
 */
const fakeChart: ExportChart = {
  toCanvas: async () =>
    ({
      width: 60,
      height: 40,
      toDataURL: () => `data:image/png;base64,${btoa(String.fromCharCode(...png(60, 40)))}`,
      getContext: () => ({
        getImageData: () => ({
          width: 60,
          height: 40,
          data: new Uint8ClampedArray(60 * 40 * 4).fill(128),
        }),
      }),
    }) as unknown as HTMLCanvasElement,
};

/** The parts of a stored (uncompressed) zip, as text. */
function parts(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder('latin1');
  const out = new Map<string, string>();
  let p = 0;
  while (view.getUint32(p, true) === 0x04034b50) {
    const size = view.getUint32(p + 18, true);
    const nameLen = view.getUint16(p + 26, true);
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nameLen));
    const start = p + 30 + nameLen;
    out.set(name, dec.decode(bytes.subarray(start, start + size)));
    p = start + size;
  }
  return out;
}

describe('charts in exports', () => {
  it('puts charts under the rows of the Excel sheet, at their size on screen', async () => {
    grid = make();
    const files = parts(await grid.getExcelBytesAsync({ charts: [fakeChart, fakeChart] }));
    const drawing = files.get('xl/drawings/drawing1.xml')!;
    // header row 1, data rows 2-3, a blank row, the chart, a blank row, the next chart
    const rows = [...drawing.matchAll(/<xdr:row>(\d+)<\/xdr:row>/g)].map((m) => Number(m[1]));
    expect(rows).toEqual([4, 6]);
    expect(drawing).toContain(`<xdr:ext cx="${30 * 9525}" cy="${20 * 9525}"/>`);
    // one picture file each: the charts are drawn apart
    expect(files.has('xl/media/image2.png')).toBe(true);
    // the sync export cannot draw them
    expect(parts(grid.getExcelBytes({ charts: [fakeChart] })).has('xl/drawings/drawing1.xml')).toBe(
      false,
    );
  });

  it('draws charts on a page after the PDF table', async () => {
    grid = make();
    const bytes = await grid.getPdfBytesAsync({ charts: [fakeChart], compress: false });
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).toContain('/Subtype /Image /Width 60 /Height 40 /ColorSpace /DeviceRGB');
    expect(text).toContain('/XObject << /Im1 ');
    expect(text).toMatch(/q 22\.5 0 0 15 34 \d+(\.\d+)? cm \/Im1 Do Q/);
    expect(text).toContain('/Count 2');
    expect(text).toContain('Page 2 of 2');
    // without charts, or in the sync call, one page
    expect(new TextDecoder('latin1').decode(grid.getPdfBytes({ charts: [fakeChart] }))).toContain(
      '/Count 1',
    );
  });

  it('starts a new page when the next picture does not fit', () => {
    const tall = {
      width: 1,
      height: 1,
      rgb: new Uint8Array(3),
      displayWidth: 400,
      displayHeight: 600,
    };
    const bytes = buildPdf(
      { columns: [{ width: 100, align: 'left' }], header: [[{ text: 'A' }]], rows: [] },
      { images: [tall, tall, tall] },
    );
    expect(new TextDecoder('latin1').decode(bytes)).toContain('/Count 4');
  });
});
