import type { GridCore } from '../core/GridCore';
import { keysOf } from './keys';

/** Routes copy / cut / paste events to the grid while it has focus. */
export class ClipboardHandler<T> {
  constructor(private readonly g: GridCore<T>) {}

  attach(): void {
    const { g } = this;
    g.listeners.on<ClipboardEvent>(document, 'copy', (e) => this.onCopy(e, false));
    g.listeners.on<ClipboardEvent>(document, 'cut', (e) => this.onCopy(e, true));
    g.listeners.on<ClipboardEvent>(document, 'paste', (e) => {
      if (g.smartPaste.takeArmed() && document.activeElement === g.grid) {
        const text = e.clipboardData?.getData('text/plain');
        if (!text) return;
        e.preventDefault();
        void g.smartPaste.run({ text });
        return;
      }
      if (!g.clipboard.isActive() || this.off('paste')) return;
      const text = e.clipboardData?.getData('text/plain');
      // no text on the clipboard (an image, files): nothing to paste. Pasting '' would clear
      // the whole range; a copied empty cell is '\r\n' or '\n', not ''
      if (!text) return;
      e.preventDefault();
      const html = g.clipboard.wantsFormats() ? e.clipboardData?.getData('text/html') : null;
      g.clipboard.paste(text, html || null);
    });
  }

  /** `keyBindings` turned the action off: the browser's own menu does not reach the grid either. */
  private off(action: 'copy' | 'cut' | 'paste'): boolean {
    return keysOf(this.g.opts.keyBindings, action).length === 0;
  }

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    const { g } = this;
    if (!g.clipboard.isActive() || this.off(cut ? 'cut' : 'copy')) return;
    e.preventDefault();
    if (cut && g.clipboard.cutRefused()) return;
    const range = { ...g.selection.range! };
    const text = g.clipboard.getSelectionText();
    // the formats go along as HTML (rich clipboard module); apps that read the text see the text
    const html = g.clipboard.copyHtml();
    e.clipboardData?.setData('text/plain', text);
    if (html !== null) e.clipboardData?.setData('text/html', html);
    g.clipboard.remember(text, cut, html);
    if (cut) g.edits.clearRange();
    g.events.emit('copy', { range, text, cut });
  }
}
