import { expect, test, type Locator } from '@playwright/test';
import { box, center, drag, header, openStory, watchErrors } from './support';

/** A cell by row id and column id, wherever it is drawn (body or frozen band). */
function at(grid: Locator, rowId: string | number, colId: string): Locator {
  return grid.locator(`.gn-row[data-row-id="${rowId}"] .gn-cell[data-col-id="${colId}"]`);
}

async function scrollGrid(grid: Locator, to: { top?: number; left?: number }): Promise<void> {
  await grid.evaluate((root, to) => {
    const s = root.querySelector<HTMLElement>('.gn-scroller')!;
    if (to.top !== undefined) s.scrollTop = to.top;
    if (to.left !== undefined) s.scrollLeft = to.left;
  }, to);
  await grid
    .page()
    .evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** The formula bar's text for the focused cell. */
function formulaBar(grid: Locator): Locator {
  return grid.locator('.gn-sheet-formula input, input.gn-sheet-formula').first();
}

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = watchErrors(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

test.describe('freeze panes', () => {
  test('frozen rows stay under the header and frozen columns stay left while the rest scrolls', async ({
    page,
  }) => {
    const grid = await openStory(page, 'spreadsheet--freeze-panes', { rows: 2, columns: 1 });
    const frozen = at(grid, 1, 'account');
    await expect(frozen).toBeVisible();
    const before = await box(frozen);
    const headerBottom = (await box(header(grid, 'Account'))).y;
    expect(before.y).toBeGreaterThan(headerBottom);

    await scrollGrid(grid, { top: 2000 });
    // the first rows are still where they were; a scrolled row is gone from the top
    const after = await box(frozen);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
    await expect(at(grid, 2, 'account')).toBeVisible();
    const scrolledRow = grid.locator('.gn-body .gn-row[data-row-id="3"]');
    await expect(scrolledRow).toHaveCount(0);
    // the band is on top of the scrolled rows, and a scrolled row shows just below it
    const band = await box(at(grid, 2, 'account'));
    const rowAt = (y: number) =>
      page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x, y)?.closest<HTMLElement>('.gn-row')?.dataset.rowId ?? null,
        [band.x + band.width / 2, y],
      );
    expect(await rowAt(band.y + band.height / 2)).toBe('2');
    expect(Number(await rowAt(band.y + band.height + 3))).toBeGreaterThan(2);

    // the frozen column stays while the center scrolls sideways
    const account = await box(at(grid, 1, 'account'));
    await scrollGrid(grid, { left: 600 });
    expect(Math.abs((await box(at(grid, 1, 'account'))).x - account.x)).toBeLessThan(1);
  });
});

test.describe('merged cells', () => {
  test('a merged area is drawn as one box over its columns; merging is undone by Ctrl+Z', async ({
    page,
  }) => {
    const grid = await openStory(page, 'spreadsheet--merge-cells', { merged: true });
    const title = at(grid, 'title', 'label');
    // one row high: drawn as a cell spanning columns
    await expect(title).toHaveAttribute('aria-colspan', '6');
    const first = await box(header(grid, 'Label'));
    const last = await box(header(grid, 'Total'));
    const tb = await box(title);
    // the title runs from Label to Total
    expect(Math.abs(tb.x - first.x)).toBeLessThan(2);
    expect(Math.abs(tb.x + tb.width - (last.x + last.width))).toBeLessThan(2);
    await expect(at(grid, 'title', 'h1')).toHaveCount(0);

    // select East Q1..Q2 and merge them from the cell menu
    await drag(
      page,
      center(await box(at(grid, 'East', 'h1'))),
      center(await box(at(grid, 'East', 'h2'))),
    );
    await at(grid, 'East', 'h1').click({ button: 'right' });
    await page.locator('.gn-menu-item[data-id="mergeCells"]').click();
    const merged = at(grid, 'East', 'h1');
    await expect(merged).toHaveAttribute('aria-colspan', '2');
    await expect(at(grid, 'East', 'h2')).toHaveCount(0);
    const q1 = await box(header(grid, 'Q1'));
    const q2 = await box(header(grid, 'Q2'));
    expect(Math.abs((await box(merged)).width - (q1.width + q2.width))).toBeLessThan(2);

    await grid
      .locator('.gn-body')
      .first()
      .click({ position: { x: 5, y: 5 } });
    await at(grid, 'West', 'label').click();
    await page.keyboard.press('Control+z');
    await expect(at(grid, 'East', 'h2')).toBeVisible();
    await expect(at(grid, 'East', 'h1')).not.toHaveAttribute('aria-colspan', '2');
  });
});

test.describe('formulas copied with the fill handle', () => {
  test('relative references move to each row; Ctrl+Z puts the cells back', async ({ page }) => {
    const grid = await openStory(page, 'spreadsheet--freeze-panes', { rows: 0, columns: 0 });
    // Feb of row 1 becomes =B2*2 (Jan of row 2, doubled)
    const source = at(grid, 1, 'feb');
    await source.dblclick();
    const editor = grid.locator('.gn-editor input, input.gn-editor').first();
    await editor.fill('=B2*2');
    await editor.press('Enter');
    const jan = async (id: number) =>
      Number((await at(grid, id, 'jan').textContent())!.replace(/\D/g, ''));
    const feb = async (id: number) =>
      Number((await at(grid, id, 'feb').textContent())!.replace(/\D/g, ''));
    await expect.poll(() => feb(1)).toBe((await jan(2)) * 2);
    const old = [await feb(2), await feb(3)];

    await source.click();
    const knob = grid.locator('.gn-range-handle');
    await expect(knob).toBeVisible();
    await drag(page, center(await box(knob)), center(await box(at(grid, 3, 'feb'))));
    await expect.poll(() => feb(2)).toBe((await jan(3)) * 2);
    await expect.poll(() => feb(3)).toBe((await jan(4)) * 2);
    await at(grid, 3, 'feb').click();
    await expect(formulaBar(grid)).toHaveValue('=B4*2');

    await page.keyboard.press('Control+z');
    await expect.poll(() => feb(2)).toBe(old[0]);
    await expect.poll(() => feb(3)).toBe(old[1]);
  });
});

test.describe('selection cursors', () => {
  test('column letters, row numbers and the corner show their own cursor images', async ({
    page,
  }) => {
    const grid = await openStory(page, 'spreadsheet--spreadsheet');
    const cursor = (sel: string) =>
      grid
        .locator(sel)
        .first()
        .evaluate((e) => getComputedStyle(e).cursor);
    // the browser keeps the image only when the whole value parses
    expect(await cursor('.gn-select-column')).toMatch(/^url\(.*\) 8 14, s-resize$/);
    expect(await cursor('.gn-select-row')).toMatch(/^url\(.*\) 14 8, e-resize$/);
    expect(await cursor('.gn-select-all')).toMatch(/^url\(.*\) 12 12, pointer$/);

    // over the grid the arrows take the theme's accent, and a new accent later on
    await grid.evaluate((root) => root.style.setProperty('--gn-accent', 'rgb(152, 129, 73)'));
    await grid.locator('.gn-select-column').first().hover();
    expect(decodeURIComponent(await cursor('.gn-select-column'))).toContain('rgb(152, 129, 73)');
  });
});

/**
 * Sends a copy or paste event as the browser does, with `text` on its clipboard (paste);
 * returns the text on the clipboard after it. The data is set on the event itself: Firefox gives
 * a synthetic event a data object of its own and ignores the one passed.
 */
function clipboard(grid: Locator, type: 'copy' | 'paste', text = ''): Promise<string> {
  return grid.page().evaluate(
    ([type, text]) => {
      const data = new DataTransfer();
      if (text) data.setData('text/plain', text);
      const e = new ClipboardEvent(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: data });
      document.dispatchEvent(e);
      return data.getData('text/plain');
    },
    [type, text],
  );
}

test.describe('row numbers', () => {
  test('the row number menu inserts as many rows as are selected and hides rows', async ({
    page,
  }) => {
    const grid = await openStory(page, 'spreadsheet--spreadsheet');
    const rowNo = (id: number) => at(grid, id, '__rownum');
    await rowNo(2).click();
    await rowNo(3).click({ modifiers: ['Shift'] });
    await rowNo(3).click({ button: 'right' });
    const insert = page.locator('.gn-menu-item[data-id="insertRowAbove"]');
    await expect(insert).toContainText('2');
    await insert.click();
    // the totals row read F1:F6; two rows inside the range make it F1:F8
    await at(grid, 7, 'total').click();
    await expect(formulaBar(grid)).toHaveValue('=SUM(F1:F8)');

    await page.keyboard.press('Control+z');
    await at(grid, 7, 'total').click();
    await expect(formulaBar(grid)).toHaveValue('=SUM(F1:F6)');

    await rowNo(4).click({ button: 'right' });
    await page.locator('.gn-menu-item[data-id="hideRows"]').click();
    await expect(at(grid, 4, 'item')).toHaveCount(0);
    await rowNo(5).click({ button: 'right' });
    await page.locator('.gn-menu-item[data-id="showRows"]').click();
    await expect(at(grid, 4, 'item')).toBeVisible();
  });
});

test.describe('workbook copy and paste', () => {
  test('a formula copied in one sheet moves its references when pasted in another', async ({
    page,
  }) => {
    await openStory(page, 'spreadsheet--workbook');
    const sheet = () => page.locator('.gn-root:visible');
    await page.getByRole('button', { name: 'Show Rates' }).click();
    const rates = sheet();
    await at(rates, 2, 'value').dblclick();
    const editor = rates.locator('.gn-editor input, input.gn-editor').first();
    await editor.fill('=B1*2');
    await editor.press('Enter');
    await at(rates, 2, 'value').click();
    const text = await clipboard(rates, 'copy');
    expect(text.trim()).not.toBe('');

    await page.getByRole('button', { name: 'Show Orders' }).click();
    const orders = sheet();
    const qty = async (id: number) => Number((await at(orders, id, 'qty').textContent())!.trim());
    const first = await qty(2);
    await at(orders, 3, 'qty').click();
    await clipboard(orders, 'paste', text);
    // Rates!B2 one column right and one row down is C2 of Orders: row 2's Qty, doubled
    await expect(formulaBar(orders)).toHaveValue('=C2*2');
    await expect.poll(() => qty(3)).toBe(first * 2);
  });
});

test.describe('sheet protection', () => {
  test('locked cells refuse typing and say so; unlocked ones edit; unprotect opens them', async ({
    page,
  }) => {
    const grid = await openStory(page, 'spreadsheet--spreadsheet', { protection: true });
    const live = grid.locator('.gn-live');
    // Item is locked: typing leaves it as it was and the live region says why
    const item = at(grid, 1, 'item');
    const before = await item.textContent();
    await item.click();
    await page.keyboard.type('x');
    await expect(grid.locator('.gn-editor')).toHaveCount(0);
    await expect(live).toContainText('protected');
    await expect(item).toHaveText(before!);
    // Q1 is unlocked: it edits
    await at(grid, 1, 'q1').click();
    await page.keyboard.type('42');
    await page.keyboard.press('Enter');
    await expect(at(grid, 1, 'q1')).toContainText('42');
    // a locked cell's menu has no Locked item while protected; unprotect, and it does
    await item.click({ button: 'right' });
    await expect(page.locator('.gn-menu-item[data-id="locked"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Unprotect sheet' }).click();
    await item.click({ button: 'right' });
    const locked = page.locator('.gn-menu-item[data-id="locked"]');
    await expect(locked).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await item.dblclick();
    await expect(grid.locator('.gn-editor')).toHaveCount(1);
  });
});

test.describe('link cells', () => {
  test('a click selects, Ctrl+click and Ctrl+Enter open; unsafe addresses stay text', async ({
    page,
  }) => {
    const grid = await openStory(page, 'spreadsheet--spreadsheet', {
      sheet: 'orders',
      links: true,
    });
    // window.open is recorded, not followed
    await page.evaluate(() => {
      const w = window as unknown as { opened: string[] };
      w.opened = [];
      window.open = ((url: string) => {
        w.opened.push(url);
        return null;
      }) as typeof window.open;
    });
    const opened = () => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
    await scrollGrid(grid, { left: 5000 });
    const site = at(grid, 1, 'site');
    const link = site.locator('a.gn-link');
    await expect(link).toHaveAttribute('href', 'https://example.com/orders/1');
    await expect(link).toHaveAttribute('tabindex', '-1');
    await link.click();
    await expect(site).toHaveClass(/gn-cell-focus/);
    expect(await opened()).toEqual([]);
    await link.click({ modifiers: ['ControlOrMeta'] });
    expect(await opened()).toEqual(['https://example.com/orders/1']);
    // the HYPERLINK formula, by keyboard
    await scrollGrid(grid, { left: 5000 });
    await at(grid, 3, 'note').click();
    await page.keyboard.press('ControlOrMeta+Enter');
    expect(await opened()).toEqual(['https://example.com/orders/1', 'https://example.com/orders']);
    await expect(at(grid, 3, 'note').locator('a')).toHaveText('Order help');
    // javascript: is text; Ctrl+Enter there is a plain Enter (moves down)
    await expect(at(grid, 4, 'site').locator('a')).toHaveCount(0);
    await expect(at(grid, 4, 'site')).toHaveText('javascript:alert(1)');
    await at(grid, 4, 'site').click();
    await page.keyboard.press('ControlOrMeta+Enter');
    expect(await opened()).toHaveLength(2);
    await expect(page.locator('.sb-log, [data-log]').first()).toContainText('beforeLinkOpen');
  });
});
