import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { ColumnDef, MenuEntry, MenuItem } from '../types';

type TextKey = Parameters<GridCore<unknown>['text']>[0];

/** Collects item groups with separators between them. */
function sections(): { items: MenuItem[]; add(list: MenuItem[]): void } {
  const items: MenuItem[] = [];
  return {
    items,
    add(list) {
      if (!list.length) return;
      if (items.length) items.push('separator');
      items.push(...list);
    },
  };
}

/** Pin left / right / unpin for a set of columns (one column, or a group's columns). */
function pinItems<T>(g: GridCore<T>, cols: Column<T>[], t: (k: TextKey) => string): MenuItem[] {
  const all = (side: 'left' | 'right') => cols.every((c) => c.pinned === side);
  const pin = (side: 'left' | 'right' | null) => () => {
    for (const c of cols) if ((c.pinned ?? null) !== side) g.cols.setPinned(c.colId, side);
  };
  return [
    { id: 'pinLeft', label: t('menuPinLeft'), checked: all('left'), action: pin('left') },
    { id: 'pinRight', label: t('menuPinRight'), checked: all('right'), action: pin('right') },
    {
      id: 'unpin',
      label: t('menuUnpin'),
      disabled: !cols.some((c) => c.pinned),
      action: pin(null),
    },
  ];
}

/**
 * "Columns" submenu: show or hide any data column. It stays open, so several columns can be
 * shown or hidden one after another; each choice updates the check marks.
 *
 * Header groups (columns with `children`) make it a tree: each group is an item above its
 * columns, which sit one step further in. A group's mark is on when all its columns are
 * shown, off when none are, and mixed between; choosing it shows them all, or hides them all
 * when they are all shown. The button before a group hides its columns from the list and
 * shows them again; the grid keeps which groups are folded for the next time the list opens.
 * A group split by a column moved out of it is listed once for each
 * part, and each part shows and hides its own columns.
 */
/** The ids of the header groups folded in a grid's column list, kept between openings. */
const foldedGroups = new WeakMap<object, Set<string>>();

function columnsItem<T>(g: GridCore<T>, t: (k: TextKey) => string): MenuItem {
  let folded = foldedGroups.get(g);
  if (!folded) foldedGroups.set(g, (folded = new Set()));
  const folds = folded;
  const current = (ids: string[]) =>
    ids.map((id) => g.columns.get(id)).filter((c): c is Column<T> => !!c);
  const ids = g.columns.all.filter((c) => c.isData).map((c) => c.colId);
  const cols = () => current(ids);

  /** A group item and the ids of the columns under it, nested groups included. */
  interface GroupRow {
    def: ColumnDef<T>;
    entry: MenuEntry;
    colIds: string[];
  }
  const groupRows: GroupRow[] = [];
  const entries: MenuEntry[] = [];
  const seen = new Map<string, number>();
  let open: GroupRow[] = [];
  for (const c of cols()) {
    // close the groups this column is not under, open the ones it is newly under
    let k = 0;
    while (k < open.length && open[k].def === c.groups[k]) k++;
    open = open.slice(0, k);
    for (; k < c.groups.length; k++) {
      const def = c.groups[k];
      const base = `columnGroup:${g.columns.groupIdOf(def) ?? def.header ?? k}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const id = n > 1 ? `${base}:${n}` : base;
      const row: GroupRow = {
        def,
        colIds: [],
        entry: {
          id,
          label: def.header ?? '',
          className: 'gn-menu-column gn-menu-column-group',
          keepOpen: true,
          // the menu sets it when the group is folded or unfolded
          get expanded() {
            return !folds.has(id);
          },
          set expanded(open: boolean) {
            if (open) folds.delete(id);
            else folds.add(id);
          },
          ...(k ? { level: k } : {}),
          action: () => {
            const under = current(row.colIds);
            const show = under.some((x) => x.hidden);
            for (const x of under) if (x.hidden === show) g.cols.setVisible(x.colId, show);
            sync();
          },
        },
      };
      groupRows.push(row);
      entries.push(row.entry);
      open.push(row);
    }
    for (const row of open) row.colIds.push(c.colId);
    const level = c.groups.length;
    entries.push({
      id: `column:${c.colId}`,
      label: c.header,
      className: 'gn-menu-column',
      keepOpen: true,
      ...(level ? { level } : {}),
      action: () => {
        const now = g.columns.get(c.colId);
        if (now) g.cols.setVisible(now.colId, now.hidden);
        sync();
      },
    });
  }
  const toggles = entries.filter((e) => e.id?.startsWith('column:'));
  const showAll: MenuEntry = {
    id: 'showAll',
    label: t('menuShowAll'),
    keepOpen: true,
    action: () => {
      cols().forEach((c) => c.hidden && g.cols.setVisible(c.colId, true));
      sync();
    },
  };
  /** The check marks and what may be chosen, from the columns as they are now. */
  const sync = () => {
    const all = cols();
    const visible = all.filter((c) => !c.hidden).length;
    for (const item of toggles) {
      const c = all.find((x) => `column:${x.colId}` === item.id);
      item.checked = !!c && !c.hidden;
      // never hide the last visible column
      item.disabled = !c || (!c.hidden && visible <= 1);
    }
    for (const { entry, colIds } of groupRows) {
      const under = current(colIds);
      const shown = under.filter((c) => !c.hidden).length;
      entry.checked = shown === under.length ? true : shown ? 'mixed' : false;
      // hiding a group whose columns are all shown must leave some column shown
      entry.disabled = !under.length || (shown === under.length && shown >= visible);
    }
    showAll.disabled = visible === all.length;
  };
  sync();
  return { id: 'columns', label: t('menuColumns'), items: [...entries, 'separator', showAll] };
}

/** The items of the "Columns" submenu, for a menu of their own (the toolbar's Columns). */
export function columnChooserItems<T>(g: GridCore<T>): MenuItem[] {
  const item = columnsItem(g, (key) => g.text(key));
  return item === 'separator' ? [] : (item.items ?? []);
}

/** Hides `cols`, unless that would hide every visible column. */
function hideItem<T>(g: GridCore<T>, cols: Column<T>[], label: string): MenuItem {
  const visible = g.columns.all.filter((c) => c.isData && !c.hidden);
  return {
    id: 'hide',
    label,
    disabled: visible.every((c) => cols.includes(c)),
    action: () => cols.forEach((c) => !c.hidden && g.cols.setVisible(c.colId, false)),
  };
}

/**
 * Move left / right for a column that can be dragged to another place: past the next data
 * column shown in its pane (pinned columns stay on their side), the single-pointer way to
 * reorder (WCAG 2.5.7). Left and right are as seen, so right to left they swap.
 */
function moveItems<T>(g: GridCore<T>, col: Column<T>, t: (k: TextKey) => string): MenuItem[] {
  if (col.def.movable === false || !col.isData) return [];
  const pane = g.columns.panes[g.columns.paneOf(col)].filter((c) => c.isData);
  const i = pane.indexOf(col);
  if (i < 0 || pane.length < 2) return [];
  const all = g.columns.all;
  const prev = pane[i - 1];
  const next = pane[i + 1];
  const earlier: MenuItem = {
    id: g.rtl ? 'moveRight' : 'moveLeft',
    label: t(g.rtl ? 'menuMoveColumnRight' : 'menuMoveColumnLeft'),
    disabled: !prev,
    action: () => prev && g.cols.moveBefore(col.colId, prev.colId),
  };
  const later: MenuItem = {
    id: g.rtl ? 'moveLeft' : 'moveRight',
    label: t(g.rtl ? 'menuMoveColumnLeft' : 'menuMoveColumnRight'),
    disabled: !next,
    // before whatever follows the next column in the full order (hidden ones included)
    action: () => next && g.cols.moveBefore(col.colId, all[all.indexOf(next) + 1]?.colId ?? null),
  };
  return g.rtl ? [later, earlier] : [earlier, later];
}

/**
 * The built-in header menu of a column. Every item has an `id`, so a `headerMenu`
 * function can find and change them: sortAsc, sortDesc, clearSort, filter, filterBuilder
 * (with the `filterBuilder` option), pinLeft, pinRight, unpin, moveLeft, moveRight,
 * columnWidth, autosize, autosizeAll, groupBy, hide, columns.
 */
/** Sort ascending, descending and clear, for one column. */
function sortItems<T>(g: GridCore<T>, col: Column<T>, t: (key: TextKey) => string): MenuItem[] {
  const dir = g.state.sort.find((s) => s.colId === col.colId)?.dir;
  const sortBy = (d: 'asc' | 'desc' | null) => () => {
    const others = g.state.sort.filter((s) => s.colId !== col.colId);
    // keep a multi-column sort when this column is already part of it
    const keep = g.state.sort.length > 1 && dir ? others : [];
    g.view.setSort(d ? [...keep, { colId: col.colId, dir: d }] : others);
  };
  return [
    { id: 'sortAsc', label: t('menuSortAsc'), checked: dir === 'asc', action: sortBy('asc') },
    { id: 'sortDesc', label: t('menuSortDesc'), checked: dir === 'desc', action: sortBy('desc') },
    { id: 'clearSort', label: t('menuClearSort'), disabled: !dir, action: sortBy(null) },
  ];
}

export function headerMenuItems<T>(g: GridCore<T>, col: Column<T>): MenuItem[] {
  const menu = sections();
  const t = (key: TextKey) => g.text(key, { column: col.header });

  if (g.view.isSortable(col)) menu.add(sortItems(g, col, t));

  const filters: MenuItem[] = [];
  const filterMenu = g.maybe('filterMenu');
  if (filterMenu?.enabled(col))
    filters.push({ id: 'filter', label: t('menuFilter'), action: () => filterMenu.open(col) });
  // each item offers a feature module's action only when the grid has the module
  const builder = g.maybe('filterBuilder');
  if (builder && g.opts.filterBuilder && col.isData && g.protection.allows('allowFilter'))
    filters.push({
      id: 'filterBuilder',
      label: t('menuFilterBuilder'),
      checked: !!g.state.advancedFilter,
      action: () => builder.open(),
    });
  menu.add(filters);

  if (col.isData) {
    menu.add(pinItems(g, [col], t));
    menu.add(moveItems(g, col, t));
    // a protected sheet sizes and hides columns only with `allowFormatColumns`
    const format = g.protection.allows('allowFormatColumns');
    const widthDialog = g.maybe('columnWidth');
    if (format)
      menu.add([
        ...(col.def.resizable === false || !widthDialog
          ? []
          : [
              {
                id: 'columnWidth',
                label: t('menuColumnWidth'),
                action: () => void widthDialog.open(col.colId),
              },
            ]),
        { id: 'autosize', label: t('menuAutosize'), action: () => g.cols.autoSize([col.colId]) },
        { id: 'autosizeAll', label: t('menuAutosizeAll'), action: () => g.cols.autoSize() },
      ]);
    if (col.def.ai)
      menu.add([
        { id: 'aiRefill', label: t('menuAiRefill'), action: () => g.ai.refill(col.colId) },
        // while it fills: a way to stop it without code
        ...(g.ai.busy(col.colId)
          ? [{ id: 'aiCancel', label: t('menuAiCancel'), action: () => g.ai.cancel(col.colId) }]
          : []),
      ]);

    if (!g.rows.isTree) {
      const groupBy = g.opts.groupBy;
      const grouped = groupBy.includes(col.colId) || (!!col.field && groupBy.includes(col.field));
      menu.add([
        {
          id: 'groupBy',
          label: t(grouped ? 'menuUngroup' : 'menuGroupBy'),
          action: () =>
            g.view.setGroupBy(
              grouped
                ? groupBy.filter((x) => x !== col.colId && x !== col.field)
                : [...groupBy, col.colId],
            ),
        },
      ]);
    }

    if (format) menu.add([hideItem(g, [col], t('menuHide')), columnsItem(g, t)]);
  }
  return menu.items;
}

/**
 * The built-in menu of a group header (a column with `children`): pin, autosize and hide
 * the group's columns, and the Columns submenu. Ids: pinLeft, pinRight, unpin, autosize,
 * autosizeAll, hide, columns.
 */
export function headerGroupMenuItems<T>(g: GridCore<T>, group: ColumnDef<T>): MenuItem[] {
  const menu = sections();
  const t = (key: TextKey) => g.text(key, { column: group.header ?? '' });
  const cols = groupColumns(g, group);
  if (!cols.length) return [];
  const shown = cols.filter((c) => !c.hidden).map((c) => c.colId);
  // a group header sorts by its first column, from a click and from its menu alike
  const by = g.view.groupSortColumn(group);
  if (by) menu.add(sortItems(g, by, t));
  menu.add(pinItems(g, cols, t));
  if (g.protection.allows('allowFormatColumns')) {
    menu.add([
      { id: 'autosize', label: t('menuAutosizeGroup'), action: () => g.cols.autoSize(shown) },
      { id: 'autosizeAll', label: t('menuAutosizeAll'), action: () => g.cols.autoSize() },
    ]);
    menu.add([hideItem(g, cols, t('menuHideGroup')), columnsItem(g, t)]);
  }
  return menu.items;
}

/** Data columns under a group header, hidden ones included. */
export function groupColumns<T>(g: GridCore<T>, group: ColumnDef<T>): Column<T>[] {
  return g.columns.all.filter((c) => c.isData && c.groups.includes(group));
}

/** The items to show: built-in, then passed through the `headerMenu` option. */
export function resolveHeaderMenu<T>(g: GridCore<T>, col: Column<T>): MenuItem[] {
  const option = g.opts.headerMenu;
  if (option === false) return [];
  const items = headerMenuItems(g, col);
  return typeof option === 'function' ? option({ column: col, items }) : items;
}

/** The group header menu: built-in, then passed through the `headerGroupMenu` option. */
export function resolveHeaderGroupMenu<T>(g: GridCore<T>, group: ColumnDef<T>): MenuItem[] {
  const option = g.opts.headerGroupMenu;
  if (option === false || g.opts.headerMenu === false) return [];
  const items = headerGroupMenuItems(g, group);
  return typeof option === 'function'
    ? option({ group, columns: groupColumns(g, group), items })
    : items;
}
