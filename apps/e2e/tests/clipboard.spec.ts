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
