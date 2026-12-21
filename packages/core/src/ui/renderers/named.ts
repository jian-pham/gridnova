// The renderers of the renderers module, by name (`renderer: 'rating'`).
import type { CellParams, CellRendererResult, RowData } from '../../types';
import type { GridCore } from '../../core/GridCore';
import type { NamedRenderer } from '../sparkline';
import { ratingRenderer } from './rating';
import { progressRenderer } from './slider';
import { avatarRenderer, imageRenderer } from './media';
import { tagsRenderer } from './tags';
import { fileRenderer } from '../../editing/fileInput';
import { treeSelectRenderer } from '../../editing/treeSelect';

/**
 * One shared renderer of a kind, for its name: these read their options from the column
 * (`rating`, `progress`, `image`…) on each call.
 */
function byName(make: () => (p: CellParams<RowData>) => CellRendererResult): NamedRenderer {
  let made: ((p: CellParams<RowData>) => CellRendererResult) | undefined;
  // the renderer reads only the cell and its column, whatever the row type
  return <T>(_g: GridCore<T>, p: CellParams<T>) => (made ??= make())(p as CellParams<RowData>);
}

export const namedRenderers: Record<string, NamedRenderer> = {
  rating: byName(ratingRenderer),
  progress: byName(progressRenderer),
  image: byName(imageRenderer),
  avatar: byName(avatarRenderer),
  tags: <T>(_g: GridCore<T>, p: CellParams<T>) => tagsRenderer<T>(p.column.def.tags)(p),
  file: byName(fileRenderer),
  treeselect: byName(treeSelectRenderer),
};
