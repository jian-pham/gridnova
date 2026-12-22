import type { CellEditor, CellParams, EditorFactory, EditorParams, RowData } from '../types';
import { textOf } from '../ui/texts';

/** A file as a cell holds it. */
export interface FileValue {
  /** The file name shown in the cell. */
  name: string;
  /** Where it can be downloaded (an uploaded file). */
  url?: string;
  /** Bytes. */
  size?: number;
  /** MIME type. */
  type?: string;
}

/** What `upload` gets besides the file. */
export interface FileUploadContext<T = RowData> {
  /** The row whose cell gets the file. */
  row: T;
  /** Aborted when the user cancels (the cancel button, Escape) or the editor closes. */
  signal: AbortSignal;
  /** Reports the progress, 0 to 100. */
  onProgress(pct: number): void;
}

/** Options of `fileEditor` (also read from the column's `upload` options). */
export interface FileEditorOptions<T = RowData> {
  /** Sends a picked file; the value becomes what it resolves (a string is taken as the URL). */
  upload?: (file: File, ctx: FileUploadContext<T>) => Promise<FileValue | string>;
  /** As the `accept` of `<input type=file>`: ".pdf,image/*". */
  accept?: string;
  /** Several files; the value is an array. */
  multiple?: boolean;
  /** Largest size in bytes. */
  maxSize?: number;
  /**
   * Save as soon as the file is picked (and uploaded).
   * @defaultValue true
   */
  commitOnPick?: boolean;
}

/** Options of `fileRenderer`. */
export interface FileRendererOptions {
  /** Show the size after the name. */
  showSize?: boolean;
}

/**
 * The browser `File` behind a value the editor made without `upload`, so the app can send it
 * when the row is saved. Kept in a WeakMap: a copy of the value (a clone, JSON) has none.
 */
const files = new WeakMap<object, File>();

/** The `File` a picked value stands for (see `fileEditor` without `upload`). */
export function fileOf(value: unknown): File | undefined {
  return value && typeof value === 'object' ? files.get(value) : undefined;
}

/** "1.4 MB". */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let n = bytes / 1024;
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u++;
  }
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[u]}`;
}

/** The files of a cell value: a `FileValue`, a URL or name string, or an array of them. */
export function filesOf(value: unknown): FileValue[] {
  if (value == null || value === '') return [];
  if (Array.isArray(value)) return value.flatMap(filesOf);
  if (typeof value === 'string') {
    const link = /^(https?:|\/|blob:|data:)/i.test(value);
    const name = link
      ? decodeURIComponent(value.split(/[?#]/)[0].split('/').pop() || value)
      : value;
    return [link ? { name, url: value } : { name }];
  }
  if (typeof value === 'object' && typeof (value as FileValue).name === 'string')
    return [value as FileValue];
  return [];
}

/** The file names, joined by ", ": the text for export, the clipboard and the filters. */
export function fileText(value: unknown): string {
  return filesOf(value)
    .map((f) => f.name)
    .join(', ');
}

/** True when `file` is one `accept` allows (extensions, `type/*`, or exact MIME types). */
export function fileAccepted(file: { name: string; type?: string }, accept?: string): boolean {
  if (!accept?.trim()) return true;
  const name = file.name.toLowerCase();
  const type = (file.type ?? '').toLowerCase();
  return accept
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .some((a) =>
      a.startsWith('.')
        ? name.endsWith(a)
        : a.endsWith('/*')
          ? type.startsWith(a.slice(0, -1))
          : type === a,
    );
}

/** The column's `upload` options under the ones given (the given win). */
function resolve<T>(p: CellParams<T>, own?: FileEditorOptions<T>): FileEditorOptions<T> {
  const fromDef = (
    p.column.def as {
      upload?: FileEditorOptions<T> | FileEditorOptions<T>['upload'];
    }
  ).upload;
  const base = typeof fromDef === 'function' ? { upload: fromDef } : fromDef;
  return { ...base, ...own };
}

class Aborted extends Error {}

/**
 * An editor for files: a box with the file name(s), a "Choose file" button and a drop target.
 * With `upload` each file is sent (progress and a cancel button show) and the value becomes
 * what it resolves; without, the value is `{ name, size, type }` and `fileOf(value)` gives the
 * `File`. A file too big, of a type `accept` refuses, or whose upload fails shows a message and
 * leaves the value as it was. Escape cancels and aborts the uploads.
 */
export function fileEditor<T extends RowData = RowData>(
  options?: FileEditorOptions<T>,
): EditorFactory<T> {
  return (p: EditorParams<T>): CellEditor => {
    const o = resolve(p, options);
    const t = (key: string, fallback: string, vars?: Record<string, string | number>) =>
      textOf(p.api, key, fallback, vars);
    let value: unknown = p.value;
    let busy: AbortController | null = null;

    const wrap = document.createElement('div');
    wrap.className = 'gn-editor gn-editor-file';
    const names = document.createElement('span');
    names.className = 'gn-file-names';
    const choose = document.createElement('button');
    choose.type = 'button';
    choose.className = 'gn-file-choose';
    choose.textContent = o.multiple
      ? t('fileChooseMany', 'Choose files')
      : t('fileChoose', 'Choose file');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'gn-file-remove';
    remove.setAttribute('aria-label', t('fileRemove', 'Remove'));
    remove.title = t('fileRemove', 'Remove');
    const progress = document.createElement('span');
    progress.className = 'gn-file-progress';
    progress.setAttribute('role', 'progressbar');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    progress.hidden = true;
    const bar = document.createElement('span');
    bar.className = 'gn-file-bar';
    progress.appendChild(bar);
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'gn-file-cancel';
    cancel.textContent = t('fileCancel', 'Cancel upload');
    cancel.hidden = true;
    const error = document.createElement('div');
    error.className = 'gn-file-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const input = document.createElement('input');
    input.className = 'gn-file-input';
    input.type = 'file';
    input.hidden = true;
    input.tabIndex = -1;
    if (o.accept) input.accept = o.accept;
    input.multiple = !!o.multiple;
    wrap.append(names, remove, progress, cancel, choose, input, error);

    const draw = () => {
      const list = filesOf(value);
      names.textContent = list.length
        ? list.map((f) => f.name).join(', ')
        : t('fileNone', 'No file');
      names.title = names.textContent;
      names.classList.toggle('gn-file-empty', !list.length);
      remove.hidden = !list.length || !!busy;
      choose.disabled = !!busy;
    };
    const showError = (message: string) => {
      error.textContent = message;
      error.hidden = !message;
      wrap.classList.toggle('gn-editor-invalid', !!message);
      // the message may hang below the grid's edge on the last row
      if (message) wrap.title = message;
      else wrap.removeAttribute('title');
    };
    const setProgress = (pct: number | null) => {
      progress.hidden = pct === null;
      cancel.hidden = pct === null;
      wrap.classList.toggle('gn-file-uploading', pct !== null);
      if (pct === null) return;
      const n = Math.round(Math.max(0, Math.min(100, pct)));
      progress.setAttribute('aria-valuenow', String(n));
      progress.setAttribute('aria-label', t('fileUploading', 'Uploading… {pct}%', { pct: n }));
      bar.style.width = `${n}%`;
      names.textContent = t('fileUploading', 'Uploading… {pct}%', { pct: n });
    };

    const done = (next: unknown) => {
      value = next;
      draw();
      if (o.commitOnPick !== false) p.commit();
    };

    /** Checks, then keeps or uploads the files. */
    const take = (list: File[]) => {
      if (busy || !list.length) return;
      const picked = o.multiple ? list : list.slice(0, 1);
      for (const f of picked) {
        if (o.maxSize !== undefined && f.size > o.maxSize)
          return showError(
            t('fileTooBig', '{name} is larger than {max}', {
              name: f.name,
              max: formatFileSize(o.maxSize),
            }),
          );
        if (!fileAccepted(f, o.accept))
          return showError(t('fileWrongType', '{name} is not an accepted type', { name: f.name }));
      }
      showError('');
      const upload = o.upload;
      if (!upload) {
        const made = picked.map((f) => {
          const v: FileValue = { name: f.name, size: f.size, type: f.type };
          files.set(v, f);
          return v;
        });
        return done(o.multiple ? made : made[0]);
      }
      const ask = (busy = new AbortController());
      const pcts = picked.map(() => 0);
      setProgress(0);
      draw();
      const sending = picked.map(
        (f, i) =>
          new Promise<FileValue>((resolveOne, rejectOne) => {
            // a cancel answers at once, whatever the upload does with the signal
            ask.signal.addEventListener('abort', () => rejectOne(new Aborted()));
            Promise.resolve()
              .then(() =>
                upload(f, {
                  row: p.row,
                  signal: ask.signal,
                  onProgress: (pct) => {
                    if (busy !== ask) return;
                    pcts[i] = pct;
                    setProgress(pcts.reduce((a, b) => a + b, 0) / pcts.length);
                  },
                }),
              )
              .then(
                (r) =>
                  resolveOne(
                    typeof r === 'string'
                      ? { name: f.name, url: r, size: f.size, type: f.type }
                      : r,
                  ),
                rejectOne,
              );
          }),
      );
      Promise.all(sending).then(
        (made) => {
          if (busy !== ask) return;
          busy = null;
          setProgress(null);
          done(o.multiple ? made : made[0]);
        },
        (err: unknown) => {
          if (busy !== ask) return;
          busy = null;
          ask.abort(); // the other files of the batch stop too
          setProgress(null);
          draw();
          if (err instanceof Aborted) return;
          const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
          showError(
            message
              ? t('fileUploadFailed', 'Upload failed: {message}', { message })
              : t('fileUploadFailedPlain', 'Upload failed'),
          );
        },
      );
    };

    const abort = () => {
      const ask = busy;
      if (!ask) return;
      busy = null;
      ask.abort();
      setProgress(null);
      draw();
    };

    choose.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      take([...(input.files ?? [])]);
      input.value = ''; // the same file can be picked again
    });
    remove.addEventListener('click', () => {
      value = o.multiple ? [] : null;
      showError('');
      draw();
      choose.focus();
    });
    cancel.addEventListener('click', () => {
      abort();
      choose.focus();
    });
    // the buttons' own keys (Space presses them); Enter, Tab and Escape go to the grid
    wrap.addEventListener('keydown', (e) => {
      if (e.key === ' ' && e.target instanceof HTMLButtonElement) e.stopPropagation();
    });
    wrap.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types?.includes?.('Files') && !e.dataTransfer?.files?.length) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      wrap.classList.add('gn-file-over');
    });
    wrap.addEventListener('dragleave', (e) => {
      if (!wrap.contains(e.relatedTarget as Node | null)) wrap.classList.remove('gn-file-over');
    });
    wrap.addEventListener('drop', (e) => {
      e.preventDefault();
      wrap.classList.remove('gn-file-over');
      take([...(e.dataTransfer?.files ?? [])]);
    });

    draw();
    return {
      el: wrap,
      focus: () => choose.focus(),
      // an upload still on its way does not count
      getValue: () => value,
      destroy: abort,
    };
  };
}

/** A cell renderer: each file's name after a small icon, a link (new tab) when it has a URL. */
export function fileRenderer<T extends RowData = RowData>(
  options: FileRendererOptions = {},
): (params: CellParams<T>) => Node | string {
  return (params) => {
    const list = filesOf(params.value);
    if (!list.length) return '';
    const out = document.createElement('span');
    out.className = 'gn-file-cell';
    for (const f of list) {
      const item = document.createElement('span');
      item.className = 'gn-file-item';
      const icon = document.createElement('span');
      icon.className = 'gn-file-icon';
      icon.setAttribute('aria-hidden', 'true');
      item.appendChild(icon);
      let name: HTMLElement;
      // only web links: a "javascript:" URL in the data must not run
      if (f.url && /^(https?:|\/|blob:|\.)/i.test(f.url)) {
        const a = document.createElement('a');
        a.href = f.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        name = a;
      } else name = document.createElement('span');
      name.className = 'gn-file-name';
      name.textContent = f.name;
      item.appendChild(name);
      if (options.showSize && f.size !== undefined) {
        const size = document.createElement('span');
        size.className = 'gn-file-size';
        size.textContent = formatFileSize(f.size);
        item.appendChild(size);
      }
      if (f.size !== undefined) item.title = `${f.name} (${formatFileSize(f.size)})`;
      out.appendChild(item);
    }
    return out;
  };
}
