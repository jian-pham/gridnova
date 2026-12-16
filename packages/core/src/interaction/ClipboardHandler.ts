import type { GridCore } from '../core/GridCore';

/** Routes copy / cut / paste events to the grid while it has focus. */
export class ClipboardHandler<T> {
  constructor(private readonly g: GridCore<T>) {}

  attach(): void {
    const { g } = this;
    g.listeners.on<ClipboardEvent>(document, 'copy', (e) => this.onCopy(e, false));
    g.listeners.on<ClipboardEvent>(document, 'cut', (e) => this.onCopy(e, true));
    g.listeners.on<ClipboardEvent>(document, 'paste', (e) => {
      if (!g.clipboard.isActive()) return;
      const text = e.clipboardData?.getData('text/plain');
      if (text === undefined) return;
      e.preventDefault();
      g.clipboard.paste(text);
    });
  }

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    const { g } = this;
    if (!g.clipboard.isActive()) return;
    e.preventDefault();
    const range = { ...g.selection.range! };
    const text = g.clipboard.getSelectionText();
    e.clipboardData?.setData('text/plain', text);
    g.clipboard.remember(text);
    if (cut) g.edits.clearRange();
    g.events.emit('copy', { range, text, cut });
  }
}
