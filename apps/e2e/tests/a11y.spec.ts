import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { type IndexEntry, openStory } from './support';

// axe-core (WCAG 2.0, 2.1 and 2.2, levels A and AA) over the grid in every story, and over
// the pop-ups it opens. Only the grid is checked (.gn-root and its pop-ups), not the story's
// own controls. Runs in every browser: the rules are the same, but what the page exposes
// (computed roles, names, colours) comes from each engine.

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

for (const story of stories) {
  test(`${story.title} / ${story.name} has no axe violations`, async ({ page, browserName }) => {
    // axe walks the page several times slower in Firefox, more so in stories that keep updating
    test.slow(browserName === 'firefox');
    await openStory(page, story.id);
    await page.waitForTimeout(300);
    expect(await audit(page)).toEqual([]);
  });
}

test.describe('pop-ups', () => {
  test('the filter popup, the header menu, the cell editor and a chart', async ({
    page,
    browserName,
  }) => {
    // four axe passes: 12-16 s alone in Firefox and WebKit, over 30 s with every worker busy
    test.slow(browserName !== 'chromium');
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

test.describe('keyboard paths for the drags', () => {
  test('the group panel is a toolbar: arrows, Alt+arrows reorder, Delete ungroups', async ({
    page,
  }) => {
    const grid = await openStory(page, 'data--group-tree-pivot');
    const panel = grid.locator('.gn-group-panel');
    await expect(panel).toHaveAttribute('role', 'toolbar');
    const chips = panel.locator('.gn-group-chip-label');
    await expect(chips).toHaveText(['Region', 'Product']);
    // one Tab stop: the first chip's ×
    await expect(panel.locator('.gn-group-chip-remove[tabindex="0"]')).toHaveCount(1);
    await panel.locator('.gn-group-chip-remove').first().focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(chips).toHaveText(['Product', 'Region']);
    const live = grid.locator('.gn-live');
    await expect(live).toHaveText('Grouped by Product, Region');
    // the keyboard stayed on the moved chip
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', /Product/);
    expect(await audit(page)).toEqual([]);
    await page.keyboard.press('Delete');
    await expect(chips).toHaveText(['Region']);
    await expect(live).toHaveText('Grouped by Region');
  });

  test('Alt+Shift+↓ moves a tree row and says where it went', async ({ page }) => {
    const grid = await openStory(page, 'data--group-tree-pivot', { mode: 'tree', rowDrag: true });
    await grid.locator('.gn-body .gn-row[data-r="1"] .gn-cell').first().click();
    const focused = () =>
      grid.evaluate((root) => {
        const s = root.querySelector('.gn-scroller')!;
        const id = s.getAttribute('aria-activedescendant');
        return id ? root.querySelector('#' + CSS.escape(id))?.textContent : null;
      });
    const name = await focused();
    await page.keyboard.press('Alt+Shift+ArrowDown');
    await expect(grid.locator('.gn-live')).toHaveText(/^Row moved to position \d+ of \d+$/);
    // the focus went with the row
    expect(await focused()).toBe(name);
  });

  test('Shift+F10 opens the cell menu, with Fill series', async ({ page }) => {
    const grid = await openStory(page, 'spreadsheet--spreadsheet');
    await grid.locator('.gn-body .gn-row[data-r="1"] .gn-cell[data-c="2"]').click();
    await page.keyboard.press('Shift+F10');
    const menu = page.locator('.gn-menu').first();
    await expect(menu).toBeVisible();
    await expect(menu.locator('.gn-menu-item[data-id="fillSeries"]')).toHaveText(/Fill series/);
    expect(await audit(page, ['.gn-menu'])).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  });
});

test.describe('forced colors (Windows High Contrast)', () => {
  test('focus, selection, range, check marks and icons keep system colours', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    const grid = await openStory(page, 'grid--playground', { checkboxColumn: true });
    test.skip(
      !(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)),
      'this browser does not emulate forced colours',
    );
    // what the system colours are in this browser
    const system = await page.evaluate(() => {
      const probe = document.createElement('div');
      document.body.appendChild(probe);
      const of = (c: string) => {
        probe.style.color = c;
        return getComputedStyle(probe).color;
      };
      const out = {
        canvas: of('Canvas'),
        text: of('CanvasText'),
        highlight: of('Highlight'),
        highlightText: of('HighlightText'),
      };
      probe.remove();
      return out;
    });
    expect(system.highlight).not.toBe(system.canvas);
    const style = (sel: string, prop: string, pseudo?: string) =>
      grid
        .locator(sel)
        .first()
        .evaluate((el, [p, ps]) => getComputedStyle(el, ps).getPropertyValue(p), [
          prop,
          pseudo ?? null,
        ] as const);

    // a sort arrow: a masked background, drawn in the text colour
    const head = grid.locator('.gn-header-leaf.gn-sortable').first();
    await head.click();
    await expect(grid.locator('.gn-sort').first()).toBeVisible();
    expect(await style('.gn-sort', 'background-color', '::before')).toBe(system.text);

    // the focused cell's outline and the grid's focus ring
    const cell = grid.locator('.gn-body .gn-row[data-r="1"] .gn-cell[data-c="3"]');
    await cell.click();
    expect(await style('.gn-range-single', 'border-top-color')).toBe(system.highlight);
    expect(await style('.gn-range-single', 'border-top-width')).toBe('2px');

    // a range: filled with Highlight
    await page.keyboard.press('Shift+ArrowDown');
    expect(await style('.gn-cell-range:not(.gn-cell-range-active)', 'background-color')).toBe(
      system.highlight,
    );

    // a checked row box: a Highlight box with a HighlightText mark
    await grid.locator('.gn-body .gn-row[data-r="0"] .gn-checkbox').first().click();
    const box = '.gn-body .gn-checkbox.gn-checked';
    await expect(grid.locator(box).first()).toBeVisible();
    // (after the box's colour transition)
    await expect.poll(() => style(box, 'background-color')).toBe(system.highlight);
    expect(await style(box, 'background-color', '::after')).toBe(system.highlightText);
    // the selected row
    await expect
      .poll(() => style('.gn-body .gn-row-selected', 'background-color'))
      .toBe(system.highlight);
  });
});
