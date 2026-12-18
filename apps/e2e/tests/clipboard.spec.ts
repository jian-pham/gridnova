import { expect, test, type Locator } from '@playwright/test';
import { openStory, watchErrors } from './support';

/** A cell by row id and column id. */
function at(grid: Locator, rowId: string | number, colId: string): Locator {
  return grid.locator(`.gn-row[data-row-id="${rowId}"] .gn-cell[data-col-id="${colId}"]`);
}

/**
 * Sends a copy or paste event as the browser does, with `data` (type → text) on its clipboard;
 * returns what the clipboard holds after it. The data is set on the event itself: Firefox gives
 * a synthetic event a data object of its own and ignores the one passed.
 */
function clipboard(
  grid: Locator,
  type: 'copy' | 'paste',
  data: Record<string, string> = {},
): Promise<Record<string, string>> {
  return grid.page().evaluate(
    ([type, data]) => {
      const board = new DataTransfer();
      for (const [t, v] of Object.entries(data)) board.setData(t, v);
      const e = new ClipboardEvent(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: board });
      document.dispatchEvent(e);
      return {
        'text/plain': board.getData('text/plain'),
        'text/html': board.getData('text/html'),
      };
    },
    [type, data] as const,
  );
}

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = watchErrors(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

test.describe('formatted clipboard', () => {
  test('a copy puts the cell formats beside the text as HTML', async ({ page }) => {
    const grid = await openStory(page, 'spreadsheet--spreadsheet');
    await at(grid, 1, 'item').click();
    await page.keyboard.press('Control+b');
    await expect(at(grid, 1, 'item')).toHaveCSS('font-weight', '700');
    const board = await clipboard(grid, 'copy');
    const text = (await at(grid, 1, 'item').textContent())!.trim();
    expect(board['text/plain']).toBe(text);
    expect(board['text/html']).toContain('urn:schemas-microsoft-com:office:excel');
    expect(board['text/html']).toContain(`<td style="font-weight:700">${text}</td>`);
  });

  test('a paste from Excel takes its formats; the text alone stays plain', async ({ page }) => {
    const grid = await openStory(page, 'spreadsheet--spreadsheet');
    const excel =
      '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style><!--' +
      'td {color:black;font-size:11.0pt;font-family:Calibri, sans-serif;border:none;}' +
      '.xl65 {color:red;font-weight:700;background:yellow;mso-pattern:black none;}' +
      '.xl66 {border-bottom:1.5pt solid windowtext;font-style:italic;}' +
      '--></style></head><body><table><!--StartFragment--><tr>' +
      '<td class=xl65>Rent</td><td class=xl66 align=right x:num="12">12</td>' +
      '</tr><!--EndFragment--></table></body></html>';
    await at(grid, 2, 'item').click();
    await clipboard(grid, 'paste', { 'text/plain': 'Rent\t12\r\n', 'text/html': excel });
    const item = at(grid, 2, 'item');
    await expect(item).toHaveText('Rent');
    await expect(item).toHaveCSS('color', 'rgb(255, 0, 0)');
    await expect(item).toHaveCSS('font-weight', '700');
    await expect(item).toHaveCSS('background-color', 'rgb(255, 255, 0)');
    const q1 = at(grid, 2, 'q1');
    await expect(q1).toHaveText('12');
    await expect(q1).toHaveCSS('font-style', 'italic');
    await expect(q1).toHaveCSS('border-bottom-width', '3px');

    // one undo step takes back values and formats
    await page.keyboard.press('Control+z');
    await expect(item).not.toHaveText('Rent');
    await expect(item).not.toHaveCSS('color', 'rgb(255, 0, 0)');

    // text that the HTML does not hold: values only
    await at(grid, 3, 'item').click();
    await clipboard(grid, 'paste', { 'text/plain': 'Other', 'text/html': excel });
    await expect(at(grid, 3, 'item')).toHaveText('Other');
    await expect(at(grid, 3, 'item')).not.toHaveCSS('color', 'rgb(255, 0, 0)');
  });
});

test.describe('rich text and pasted merges', () => {
  test('a rich cell draws its runs, keeps them through an edit and copies them', async ({
    page,
  }) => {
    const grid = await openStory(page, 'spreadsheet--spreadsheet');
    const cell = at(grid, 3, 'item');
    await expect(cell).toHaveText('Software');
    const run = cell.locator('.gn-run');
    await expect(run).toHaveText('ware');
    await expect(run).toHaveCSS('font-weight', '700');
    await expect(run).toHaveCSS('font-style', 'italic');
    // the plain part is not bold
    expect(await cell.evaluate((e) => getComputedStyle(e).fontWeight)).not.toBe('700');

    await cell.click();
    const board = await clipboard(grid, 'copy');
    expect(board['text/plain']).toBe('Software');
    expect(board['text/html']).toContain(
      'Soft<span style="font-weight:700;font-style:italic">ware</span>',
    );

    // typed at the end of the bold part: bold too; the plain start stays plain
    await page.keyboard.press('F2');
    await page.keyboard.type('s');
    await page.keyboard.press('Enter');
    await expect(cell).toHaveText('Softwares');
    await expect(cell.locator('.gn-run')).toHaveText('wares');
    await page.keyboard.press('Control+z');
    await expect(cell.locator('.gn-run')).toHaveText('ware');
  });

  test('a paste formatted in part keeps its runs; a merged table stays merged', async ({
    page,
  }) => {
    const grid = await openStory(page, 'spreadsheet--spreadsheet');
    await at(grid, 2, 'item').click();
    await clipboard(grid, 'paste', {
      'text/plain': 'Net gain\r\n',
      'text/html':
        '<html><head><style>.font5{color:#00B050;font-weight:700}</style></head><body><table>' +
        '<tr><td>Net <font class="font5">gain</font></td></tr></table></body></html>',
    });
    const run = at(grid, 2, 'item').locator('.gn-run');
    await expect(run).toHaveText('gain');
    await expect(run).toHaveCSS('color', 'rgb(0, 176, 80)');

    const q1 = at(grid, 4, 'q1');
    const width = (await q1.boundingBox())!.width;
    await q1.click();
    await clipboard(grid, 'paste', {
      'text/plain': '5\t\r\n',
      'text/html': '<table><tr><td colspan="2" x:num="5">5</td></tr></table>',
    });
    // one box over Q1 and Q2; Q2's own cell is not drawn
    await expect(q1).toHaveText('5');
    expect((await q1.boundingBox())!.width).toBeGreaterThan(width * 1.8);
    await expect(at(grid, 4, 'q2')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(at(grid, 4, 'q2')).toHaveCount(1);
    expect((await q1.boundingBox())!.width).toBeLessThan(width * 1.2);
  });
});
