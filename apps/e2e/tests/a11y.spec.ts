import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { type IndexEntry, openStory } from './support';

// axe-core (WCAG 2.0, 2.1 and 2.2, levels A and AA) over the grid in every story, and over
// the pop-ups it opens. Only the grid is checked (.gn-root and its pop-ups), not the story's
// own controls. Runs in Chromium only: the rules are the same in every browser.

const indexFile = fileURLToPath(
  new URL('../../storybook/storybook-static/index.json', import.meta.url),
);
const stories = existsSync(indexFile)
  ? Object.values(
      (JSON.parse(readFileSync(indexFile, 'utf8')) as { entries: Record<string, IndexEntry> })
        .entries,
    ).filter((e) => e.type === 'story')
  : [];

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** The violations axe finds in the grids and pop-ups on the page, one line each. */
async function audit(page: Page, include = ['.gn-root']): Promise<string[]> {
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  for (const sel of include) builder = builder.include(sel);
  const { violations } = await builder.analyze();
  return violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help} — ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(' '))
        .join(', ')}${v.nodes.length > 3 ? ` and ${v.nodes.length - 3} more` : ''}`,
  );
}

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'axe runs once, in Chromium');
});

for (const story of stories) {
  test(`${story.title} / ${story.name} has no axe violations`, async ({ page }) => {
    await openStory(page, story.id);
    await page.waitForTimeout(300);
    expect(await audit(page)).toEqual([]);
  });
}

test.describe('pop-ups', () => {
  test('the filter popup, the header menu, the cell editor and a chart', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing');
    const head = grid.locator('.gn-header-leaf').nth(3);
    await head.hover();
    await head.locator('.gn-filter-btn').click({ force: true });
    await expect(grid.locator('.gn-filter-menu')).toBeVisible();
    expect(await audit(page, ['.gn-filter-menu'])).toEqual([]);
    await page.keyboard.press('Escape');

    await head.click({ button: 'right' });
    await expect(page.locator('.gn-menu').first()).toBeVisible();
    expect(await audit(page, ['.gn-menu'])).toEqual([]);
    await page.keyboard.press('Escape');

    await grid.locator('.gn-body .gn-row[data-r="1"] .gn-cell[data-c="3"]').dblclick();
    await expect(grid.locator('.gn-editor').first()).toBeVisible();
    expect(await audit(page)).toEqual([]);
    await page.keyboard.press('Escape');
  });

  test('column groups over pinned columns, with the filter row', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground', {
      columnGroups: 'collapsible',
      pinnedColumns: true,
      filterRow: true,
    });
    await expect(grid.locator('.gn-header-group[role="columnheader"]').first()).toBeVisible();
    expect(await audit(page)).toEqual([]);
  });

  test('a chart', async ({ page }) => {
    await openStory(page, 'spreadsheet--charts');
    await page.waitForTimeout(300);
    expect(await audit(page, ['.gn-chart'])).toEqual([]);
  });
});

test.describe('keyboard resize and the live region', () => {
  test('Alt+→ on a header widens the column and the change is read out', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    // a data column (past the check box and row number columns)
    const head = grid.locator('.gn-header-leaf.gn-sortable').first();
    const colId = await head.getAttribute('data-col-id');
    const cell = grid.locator(`.gn-body .gn-row[data-r="0"] .gn-cell[data-col-id="${colId}"]`);
    await cell.click();
    await page.keyboard.press('ArrowUp');
    await expect(head).toHaveClass(/gn-header-focused/);
    const before = (await head.boundingBox())!.width;
    await page.keyboard.press('Alt+ArrowRight');
    await expect.poll(async () => (await head.boundingBox())!.width).toBeCloseTo(before + 10, 0);
    const live = grid.locator('.gn-live');
    await expect(live).toHaveText(/pixels wide/);
    await page.keyboard.press('Enter');
    await expect(live).toHaveText(/^Sorted by .+, ascending/);
    // still on the page: Alt+← is not the browser's Back here
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(head).toHaveClass(/gn-header-focused/);
  });
});
