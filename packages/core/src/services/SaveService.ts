import type { RowNode, SaveHandler, SavePayload, SaveResult } from '../types';
import type { GridCore } from '../core/GridCore';

/**
 * The save cycle: validate → send changes to your API → commit (or keep the changes and show
 * the server's errors).
 */
export class SaveService<T> {
  private busy = false;

  constructor(private readonly g: GridCore<T>) {}

  get isSaving(): boolean {
    return this.busy;
  }

  payload(): SavePayload<T> {
    return { ...this.g.rows.getChanges(), rows: this.g.rows.getSaveData() };
  }

  async save(handler?: SaveHandler<T>, options: { validate?: boolean } = {}): Promise<SaveResult> {
    const { g } = this;
    const run = handler ?? g.opts.onSave;
    if (!run) throw new Error('[gridnova] save() needs a handler or the `onSave` option');
    if (this.busy)
      return {
        ok: false,
        saved: 0,
        errors: [],
        reason: 'exception',
        error: new Error('save in progress'),
      };

    g.editing.commitQuietly();
    if (options.validate !== false) {
      const waits = g.edits.async.used;
      let invalid = g.edits.validateAll({ onlyChanged: true, focus: !waits });
      if (waits) {
        // the first pass starts the async checks it needs; wait for them, then count again
        if (!invalid.length && g.edits.async.busy) {
          this.setBusy(true);
          try {
            await g.edits.async.settle();
          } finally {
            this.setBusy(false);
          }
        }
        invalid = g.edits.validateAll({ onlyChanged: true, focus: true });
      }
      if (invalid.length) {
        return this.finish({
          ok: false,
          saved: 0,
          errors: invalid.map(({ rowId, colId, message }) => ({ rowId, colId, message })),
          reason: 'invalid',
        });
      }
    }
    const payload = this.payload();
    if (!payload.rows.length) return this.finish({ ok: true, saved: 0, errors: [] });
    if (!g.events.ask('beforeSave', { payload })) {
      return this.finish({ ok: false, saved: 0, errors: [], reason: 'cancelled' });
    }

    this.setBusy(true);
    g.events.emit('saveStart', { payload });
    try {
      const response = (await run(payload)) || {};
      if (response.errors?.length) {
        this.showServerErrors(response.errors);
        return this.finish({
          ok: false,
          saved: 0,
          errors: response.errors.map((e) => ({ ...e, rowId: String(e.rowId) })),
          reason: 'server',
        });
      }
      for (const u of response.updates ?? []) {
        const node = g.rows.get(String(u.rowId));
        if (!node) continue;
        // write without history or change tracking: these are the saved values
        Object.assign(node.data as object, u.values);
        g.view.forgetText([node]);
      }
      g.data.commit();
      return this.finish({ ok: true, saved: payload.rows.length, errors: [] });
    } catch (error) {
      return this.finish({ ok: false, saved: 0, errors: [], reason: 'exception', error });
    } finally {
      this.setBusy(false);
    }
  }

  private showServerErrors(
    errors: Array<{ rowId: string | number; colId?: string; message: string }>,
  ): void {
    const { g } = this;
    for (const e of errors) {
      const node: RowNode<T> | undefined = g.rows.get(String(e.rowId));
      if (!node) continue;
      (node.errors ??= {})[e.colId ?? '_row'] = e.message;
    }
    g.renderer.invalidate();
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    const { g } = this;
    g.root.classList.toggle('gn-busy', busy);
    g.root.setAttribute('aria-busy', String(busy));
    g.frame.setStatus(busy ? g.text('saving') : null);
  }

  private finish(result: SaveResult): SaveResult {
    this.g.events.emit('saveEnd', { result });
    return result;
  }
}
