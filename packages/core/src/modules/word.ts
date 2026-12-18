// gridnova/modules/word: Word export.
import type { GridModule } from '../core/modules';
import { buildDocx } from '../export/docx';

/** Word export (`exportWord`, `getWordBytes`). Needed with `gridnova/lite` only. */
export const wordModule: GridModule<'word'> = { name: 'word', parts: { buildDocx } };
