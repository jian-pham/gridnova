import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';
import {
  fileAccepted,
  fileEditor,
  fileOf,
  fileRenderer,
  fileText,
  filesOf,
  formatFileSize,
  type FileEditorOptions,
  type FileUploadContext,
  type FileValue,
} from '../src/editing/fileInput';

interface Row {
  id: number;
  doc: unknown;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(o: FileEditorOptions<Row> = {}, doc: unknown = { name: 'old.pdf', size: 3 }) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'id' },
      { field: 'doc', editor: fileEditor(o), renderer: fileRenderer({ showSize: true }) },
    ],
    rowData: [{ id: 1, doc }],
    getRowId: (r) => r.id,
    editable: true,
  });
  grid.startEditing(0, 1);
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const ed = () => host.querySelector<HTMLElement>('.gn-editor-file')!;
const pick = (...files: File[]) => {
  const input = ed().querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
};
const alertText = () => {
  const a = ed().querySelector<HTMLElement>('[role="alert"]')!;
  return a.hidden ? '' : a.textContent;
};
const flush = () => new Promise((r) => setTimeout(r, 0));
const pdf = (name = 'a.pdf', bytes = 4) =>
  new File(['x'.repeat(bytes)], name, { type: 'application/pdf' });

/** An upload the test answers by hand. */
function fakeUpload() {
  const calls: Array<{
    file: File;
    ctx: FileUploadContext;
    resolve: (v: FileValue | string) => void;
    reject: (e: unknown) => void;
  }> = [];
  const upload = (file: File, ctx: FileUploadContext) =>
    new Promise<FileValue | string>((resolve, reject) =>
      calls.push({ file, ctx, resolve, reject }),
    );
  return { calls, upload };
}

describe('file helpers', () => {
  it('reads values, sizes and accept lists', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(filesOf('https://x.test/files/Report%201.pdf?v=2')).toEqual([
      { name: 'Report 1.pdf', url: 'https://x.test/files/Report%201.pdf?v=2' },
    ]);
    expect(filesOf(['a.txt', { name: 'b.txt' }]).map((f) => f.name)).toEqual(['a.txt', 'b.txt']);
    expect(fileText([{ name: 'a' }, { name: 'b' }])).toBe('a, b');
    expect(fileText(null)).toBe('');
    expect(fileAccepted({ name: 'x.PDF', type: '' }, '.pdf')).toBe(true);
    expect(fileAccepted({ name: 'x.png', type: 'image/png' }, '.pdf, image/*')).toBe(true);
    expect(fileAccepted({ name: 'x.txt', type: 'text/plain' }, '.pdf,image/*')).toBe(false);
  });
});

describe('file editor', () => {
  it('shows the current file and keeps a picked one with its File', () => {
    make();
    expect(ed().querySelector('.gn-file-names')!.textContent).toBe('old.pdf');
    expect(document.activeElement).toBe(ed().querySelector('.gn-file-choose'));
    const f = pdf();
    pick(f);
    expect(grid.isEditing).toBe(false);
    const v = grid.getValue(1, 'doc') as FileValue;
    expect(v).toEqual({ name: 'a.pdf', size: 4, type: 'application/pdf' });
    expect(fileOf(v)).toBe(f);
    expect(Object.keys(v)).toEqual(['name', 'size', 'type']);
  });

  it('refuses a file too big or of the wrong type, keeping the old value', () => {
    make({ maxSize: 10, accept: '.pdf' });
    pick(pdf('big.pdf', 20));
    expect(alertText()).toBe('big.pdf is larger than 10 B');
    expect(ed().classList.contains('gn-editor-invalid')).toBe(true);
    pick(new File(['x'], 'a.exe'));
    expect(alertText()).toBe('a.exe is not an accepted type');
    expect(grid.isEditing).toBe(true);
    grid.stopEditing();
    expect(grid.getValue(1, 'doc')).toEqual({ name: 'old.pdf', size: 3 });
  });

  it('takes several files with multiple, and a dropped one', () => {
    make({ multiple: true, commitOnPick: false }, null);
    expect(ed().querySelector('.gn-file-names')!.textContent).toBe('No file');
    pick(pdf('a.pdf'), pdf('b.pdf'));
    expect(grid.isEditing).toBe(true);
    expect(ed().querySelector('.gn-file-names')!.textContent).toBe('a.pdf, b.pdf');
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [pdf('c.pdf')] } });
    ed().dispatchEvent(drop);
    grid.stopEditing();
    expect((grid.getValue(1, 'doc') as FileValue[]).map((f) => f.name)).toEqual(['c.pdf']);
  });

  it('removes the file', () => {
    make();
    ed().querySelector<HTMLButtonElement>('.gn-file-remove')!.click();
    grid.stopEditing();
    expect(grid.getValue(1, 'doc')).toBeNull();
  });

  it('uploads with progress; the value is what the upload gives', async () => {
    const { calls, upload } = fakeUpload();
    make({ upload });
    pick(pdf());
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0].ctx.row).toEqual({ id: 1, doc: { name: 'old.pdf', size: 3 } });
    calls[0].ctx.onProgress(40);
    const bar = ed().querySelector<HTMLElement>('[role="progressbar"]')!;
    expect(bar.hidden).toBe(false);
    expect(bar.getAttribute('aria-valuenow')).toBe('40');
    expect(ed().querySelector('.gn-file-names')!.textContent).toBe('Uploading… 40%');
    expect(ed().querySelector<HTMLButtonElement>('.gn-file-choose')!.disabled).toBe(true);
    calls[0].resolve('https://cdn.test/a.pdf');
    await flush();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'doc')).toEqual({
      name: 'a.pdf',
      url: 'https://cdn.test/a.pdf',
      size: 4,
      type: 'application/pdf',
    });
  });

  it('cancels an upload with its button, keeping the old value', async () => {
    const { calls, upload } = fakeUpload();
    make({ upload });
    pick(pdf());
    await flush();
    ed().querySelector<HTMLButtonElement>('.gn-file-cancel')!.click();
    expect(calls[0].ctx.signal.aborted).toBe(true);
    expect(ed().querySelector<HTMLElement>('[role="progressbar"]')!.hidden).toBe(true);
    // an answer after the cancel is ignored
    calls[0].resolve({ name: 'late.pdf' });
    await flush();
    expect(grid.isEditing).toBe(true);
    expect(alertText()).toBe('');
    grid.stopEditing();
    expect(grid.getValue(1, 'doc')).toEqual({ name: 'old.pdf', size: 3 });
  });

  it('Escape cancels the edit and aborts the upload', async () => {
    const { calls, upload } = fakeUpload();
    make({ upload });
    pick(pdf());
    await flush();
    ed().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(grid.isEditing).toBe(false);
    expect(calls[0].ctx.signal.aborted).toBe(true);
  });

  it('shows a failed upload and keeps the old value', async () => {
    const { calls, upload } = fakeUpload();
    make({ upload });
    pick(pdf());
    await flush();
    calls[0].reject(new Error('server said no'));
    await flush();
    expect(alertText()).toBe('Upload failed: server said no');
    expect(grid.isEditing).toBe(true);
    expect(ed().querySelector('.gn-file-names')!.textContent).toBe('old.pdf');
    grid.stopEditing();
    expect(grid.getValue(1, 'doc')).toEqual({ name: 'old.pdf', size: 3 });
  });

  it('localeText changes its texts', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'doc', editor: fileEditor() }],
      rowData: [{ id: 1, doc: null }],
      editable: true,
      localeText: { fileChoose: 'Chọn tệp', fileNone: 'Chưa có tệp' } as never,
    });
    grid.startEditing(0, 0);
    expect(ed().querySelector('.gn-file-choose')!.textContent).toBe('Chọn tệp');
    expect(ed().querySelector('.gn-file-names')!.textContent).toBe('Chưa có tệp');
  });
});

describe('file renderer', () => {
  it('shows names with an icon and links that open in a new tab', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'doc', renderer: fileRenderer() }],
      rowData: [
        { id: 1, doc: [{ name: 'a.pdf', url: 'https://x.test/a.pdf' }, { name: 'b.txt' }] },
        { id: 2, doc: { name: 'evil', url: 'javascript:alert(1)' } },
      ],
    });
    const cells = host.querySelectorAll('.gn-body .gn-cell');
    const links = cells[0].querySelectorAll<HTMLAnchorElement>('a.gn-file-name');
    expect(links).toHaveLength(1);
    expect(links[0].href).toBe('https://x.test/a.pdf');
    expect(links[0].target).toBe('_blank');
    expect(links[0].rel).toContain('noopener');
    expect(cells[0].querySelectorAll('.gn-file-icon')).toHaveLength(2);
    expect(cells[0].textContent).toBe('a.pdfb.txt');
    expect(cells[1].querySelector('a')).toBeNull();
    expect(cells[1].textContent).toBe('evil');
  });
});
