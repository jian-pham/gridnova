import { expect, test, type Locator, type Page } from '@playwright/test';
import { cell, openStory, watchErrors } from './support';

// Focusing a cell on the grid's last column or row must not make the scroll area bigger than
// the columns and rows: the fill handle used to hang past that cell, so with columns that fill
// the width a horizontal scrollbar appeared and the grid shifted (and the last row scrolled a
// few pixels further). These measure the scroller around each edge cell.

const KANBAN_GRID = 'kanban-board--with-grid';
const FILL = 'data-grid-selection-clipboard-fill-handle--try-it';
const PLAYGROUND = 'grid--playground';

interface Extent {
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
  contentWidth: number;
  contentHeight: number;
  scrollLeft: number;
  /** Height the horizontal scrollbar takes (0 when there is none). */
  hBar: number;
}

function extent(grid: Locator): Promise<Extent> {
  return grid.evaluate((root) => {
    const s = root.querySelector<HTMLElement>('.gn-scroller')!;
    const c = root.querySelector<HTMLElement>('.gn-content')!;
    return {
      scrollWidth: s.scrollWidth,
      clientWidth: s.clientWidth,
      scrollHeight: s.scrollHeight,
      clientHeight: s.clientHeight,
      contentWidth: c.offsetWidth,
      contentHeight: c.offsetHeight,
      scrollLeft: s.scrollLeft,
      hBar: s.offsetHeight - s.clientHeight,
    };
  });
}

/** Lets the grid paint after a focus move (rows and outlines are drawn in a frame). */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))),
  );
}

/** Nothing reaches past the columns and rows: the scroll area is the content's size. */
async function expectNoOverflow(grid: Locator, label: string): Promise<Extent> {
  await settle(grid.page());
  const e = await extent(grid);
  expect(e.scrollWidth, `${label}: scrollWidth`).toBeLessThanOrEqual(
    Math.max(e.clientWidth, e.contentWidth),
  );
  expect(e.scrollHeight, `${label}: scrollHeight`).toBeLessThanOrEqual(
    Math.max(e.clientHeight, e.contentHeight),
  );
  return e;
}

/** The number of displayed columns, from the header. */
function columnCount(grid: Locator): Promise<number> {
  return grid.evaluate((root) => {
    const cols = [...root.querySelectorAll('.gn-header .gn-header-cell[data-col-id]')];
    const idx = cols.map((c) => Number(c.getAttribute('aria-colindex') ?? 0));
    return Math.max(cols.length, ...idx);
  });
}

/** The last body row drawn, by display index. */
function lastDrawnRow(grid: Locator): Promise<number> {
  return grid
    .locator('.gn-body .gn-row[data-r]')
    .evaluateAll((rows) => Math.max(...rows.map((r) => Number(r.getAttribute('data-r')))));
}

/** The handle is drawn, and wholly inside the grid's scroller box (not clipped away). */
async function expectHandleInside(grid: Locator, label: string): Promise<void> {
  const at = await grid.evaluate((root) => {
    // drawn: neither it nor its range box is hidden
    const h = [...root.querySelectorAll<HTMLElement>('.gn-body .gn-range-handle')].find(
      (k) => k.getClientRects().length > 0,
    );
    if (!h) return null;
    const a = h.getBoundingClientRect();
    const s = root.querySelector<HTMLElement>('.gn-scroller')!.getBoundingClientRect();
    return { left: a.left - s.left, right: s.right - a.right, width: a.width };
  });
  expect(at, `${label}: fill handle drawn`).not.toBeNull();
  expect(at!.width, `${label}: fill handle width`).toBeGreaterThan(0);
  expect(at!.left, `${label}: fill handle inside on the left`).toBeGreaterThanOrEqual(-0.5);
  expect(at!.right, `${label}: fill handle inside on the right`).toBeGreaterThanOrEqual(-0.5);
}

/** Clicks the last column of the first row, then the bottom-right cell; arrows and Ctrl+End. */
async function walkEdges(grid: Locator, label: string, handle: boolean): Promise<void> {
  const page = grid.page();
  const before = await extent(grid);
  const cols = await columnCount(grid);
  await cell(grid, 0, 0).click();
  await expectNoOverflow(grid, `${label} first cell`);
  await cell(grid, 0, cols - 1).click();
  const last = await expectNoOverflow(grid, `${label} last column, click`);
  // columns that fill the width get no scrollbar and do not move
  if (before.scrollWidth <= before.clientWidth) {
    expect(last.hBar, `${label}: no horizontal scrollbar`).toBe(before.hBar);
    expect(last.scrollLeft, `${label}: not shifted`).toBe(0);
  }
  if (handle) await expectHandleInside(grid, `${label} last column`);
  await page.keyboard.press('Home');
  await page.keyboard.press('End');
  await expectNoOverflow(grid, `${label} End`);
  await page.keyboard.press('Control+End');
  await expectNoOverflow(grid, `${label} Ctrl+End`);
  if (handle) await expectHandleInside(grid, `${label} bottom-right`);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expectNoOverflow(grid, `${label} arrows on the last row`);
  // a click on the bottom-right cell, after scrolling there
  const row = await lastDrawnRow(grid);
  await cell(grid, row, cols - 1).click();
  await expectNoOverflow(grid, `${label} bottom-right, click`);
}

test.describe('focus on an edge cell', () => {
  test('the grid beside the Kanban board: last column and last row', async ({ page }) => {
    const errors = watchErrors(page);
    const grid = await openStory(page, KANBAN_GRID);
    await walkEdges(grid, 'kanban grid', true);
    expect(errors).toEqual([]);
  });

  test('fill handle: ranges and the editor on the edge', async ({ page }) => {
    const errors = watchErrors(page);
    // the story starts with a range that ends on the last column
    const grid = await openStory(page, FILL);
    await expectNoOverflow(grid, 'range on the last column');
    await walkEdges(grid, 'fill handle', true);
    // a range from the middle to the bottom-right corner
    await page.keyboard.press('Control+Home');
    await cell(grid, 0, 1).click();
    await page.keyboard.press('Control+Shift+End');
    await expectNoOverflow(grid, 'range to the corner');
    await expectHandleInside(grid, 'range to the corner');
    // the editor on the bottom-right cell
    await page.keyboard.press('Control+End');
    await page.keyboard.press('F2');
    await expect(grid.locator('.gn-cell-editing')).toHaveCount(1);
    await expectNoOverflow(grid, 'editor on the last cell');
    await page.keyboard.press('Escape');
    await expectNoOverflow(grid, 'editor closed');
    expect(errors).toEqual([]);
  });

  test('the handle sits at the same place in every cell', async ({ page }) => {
    const grid = await openStory(page, FILL);
    const cols = await columnCount(grid);
    // from the corner of the outline to the corner of the handle
    const inset = async () => {
      await settle(page);
      return grid.evaluate((root) => {
        const h = [...root.querySelectorAll<HTMLElement>('.gn-body .gn-range-handle')].find(
          (k) => k.getClientRects().length > 0,
        )!;
        const a = h.getBoundingClientRect();
        const b = h.parentElement!.getBoundingClientRect();
        return [Math.round(b.right - a.right), Math.round(b.bottom - a.bottom)];
      });
    };
    await cell(grid, 1, 1).click();
    const middle = await inset();
    expect(Math.min(...middle), 'inside the outline').toBeGreaterThanOrEqual(0);
    await cell(grid, 1, cols - 1).click();
    expect(await inset(), 'last column').toEqual(middle);
    await page.keyboard.press('Control+End');
    expect(await inset(), 'last cell').toEqual(middle);
  });

  const noHandle: Record<string, boolean>[] = [
    { fillHandle: false },
    { enableRangeSelection: false },
  ];
  for (const args of noHandle) {
    test(`without the handle: ${JSON.stringify(args)}`, async ({ page }) => {
      const grid = await openStory(page, FILL, args);
      await walkEdges(grid, JSON.stringify(args), false);
    });
  }

  for (const gridDir of ['ltr', 'rtl']) {
    test(`pinned columns, ${gridDir}`, async ({ page }) => {
      const grid = await openStory(
        page,
        PLAYGROUND,
        { editable: true, pinnedColumns: true, rowCount: 50 },
        { gridDir },
      );
      await walkEdges(grid, `pinned ${gridDir}`, true);
    });
  }

  test('right to left without pinned columns', async ({ page }) => {
    const grid = await openStory(page, KANBAN_GRID, {}, { gridDir: 'rtl' });
    await walkEdges(grid, 'kanban grid rtl', true);
  });

  for (const density of ['compact', 'comfortable']) {
    test(`density ${density}`, async ({ page }) => {
      const grid = await openStory(page, PLAYGROUND, { editable: true, rowCount: 50, density });
      await walkEdges(grid, density, true);
    });
  }

  for (const gridTheme of [
    'gn-theme-dark',
    'gn-theme-borderless',
    'gn-theme-ledger',
    'gn-theme-paper',
    'gn-theme-ticker',
  ]) {
    test(`theme ${gridTheme}`, async ({ page }) => {
      const grid = await openStory(page, KANBAN_GRID, {}, { gridTheme });
      await walkEdges(grid, gridTheme, true);
    });
  }
});

for (const deviceScaleFactor of [1.25, 1.5]) {
  test.describe(`focus on an edge cell at ${deviceScaleFactor}x`, () => {
    // fractional device pixels: sizes round, and must still not reach past the content
    test.use({ deviceScaleFactor, viewport: { width: 1001, height: 699 } });

    for (const id of [KANBAN_GRID, FILL]) {
      test(`last column and last row: ${id}`, async ({ page }) => {
        const grid = await openStory(page, id);
        await walkEdges(grid, `${id} ${deviceScaleFactor}x`, true);
      });
    }
  });
}
