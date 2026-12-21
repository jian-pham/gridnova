// gridnova/modules/clipboard-html: copying and pasting tables as HTML.
import type { GridModule } from '../core/modules';
import { alignRuns, parseClipboardHtml, toClipboardHtml } from '../export/clipboardHtml';

/**
 * Rich clipboard: copy puts an HTML table next to the text, paste reads one (formats, and
 * tables from Excel or web pages). Without it the grid copies and pastes plain text. Needed
 * with `gridnova/lite` only.
 */
export const clipboardHtmlModule: GridModule<'clipboardHtml'> = {
  name: 'clipboardHtml',
  parts: { toClipboardHtml, parseClipboardHtml, alignRuns },
};

export { parseClipboardHtml, toClipboardHtml } from '../export/clipboardHtml';
export type { ClipboardHtml, ClipboardHtmlCell } from '../export/clipboardHtml';
export type { RunLook } from '../utils/richText';
