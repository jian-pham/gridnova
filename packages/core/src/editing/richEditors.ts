// The editors of the editors module: the calendar for dates, and the rich controls.
import type { BuiltinEditor, EditorFactory } from '../types';
import { useNative } from '../ui/Select';
import { nativeDate } from './editors';
import { dateEditor as calendarDateEditor, dateRangeEditor, dateTimeEditor } from './dateEditors';
import { nativeTimeEditor, timeEditor } from './timeEditor';
import { multiSelectEditor } from './multiSelect';
import { treeSelectEditor } from './treeSelect';
import { fileEditor } from './fileInput';
import { ratingEditor } from '../ui/renderers/rating';
import { sliderEditor } from '../ui/renderers/slider';

export const richEditors: Partial<Record<BuiltinEditor, EditorFactory>> = {
  // the calendar, or the browser's input where the app asks for native controls
  date: (p) =>
    useNative(p.api.getOptions()) ? nativeDate(p) : calendarDateEditor(p.column.def.dateInput)(p),
  datetime: (p) => dateTimeEditor(p.column.def.dateInput)(p),
  daterange: (p) => dateRangeEditor(p.column.def.dateInput)(p),
  time: (p) =>
    useNative(p.api.getOptions()) ? nativeTimeEditor(p) : timeEditor(p.column.def.timeInput)(p),
  multiselect: (p) => multiSelectEditor(p.column.def.multiSelect)(p),
  treeselect: treeSelectEditor(),
  file: fileEditor(),
  rating: ratingEditor(),
  slider: sliderEditor(),
};
