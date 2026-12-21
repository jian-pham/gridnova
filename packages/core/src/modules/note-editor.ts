// gridnova/modules/note-editor: the cell note editor.
import type { GridModule } from '../core/modules';
import { NoteEditor } from '../features/noteEditor/NoteEditor';

/**
 * The cell note editor (Shift+F2, the cell menu, `openNoteEditor`). Notes show and export without it. `gridnova` and `gridnova/lite` register it.
 */
export const noteEditorModule: GridModule<'noteEditor'> = {
  name: 'noteEditor',
  create: (core) => new NoteEditor(core),
};
