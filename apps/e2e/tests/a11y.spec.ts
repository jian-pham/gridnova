import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { contentOf, type IndexEntry, openContent, openStory } from './support';

// axe-core (WCAG 2.0, 2.1 and 2.2, levels A and AA) over the grid, chart or calendar in every
// story, and over the pop-ups it opens. Only that is checked (the root and its pop-ups), not
// the story's own controls. Runs in every browser: the rules are the same, but what the page exposes
// (computed roles, names, colours) comes from each engine.

const indexFile = fileURLToPath(
  new URL('../../storybook/storybook-static/index.json', import.meta.url),
);
// tests/kanban.spec.ts audits the Kanban stories
const stories = existsSync(indexFile)
  ? Object.values(
      (JSON.parse(readFileSync(indexFile, 'utf8')) as { entries: Record<string, IndexEntry> })
        .entries,
    ).filter((e) => e.type === 'story' && !e.title.startsWith('Kanban/'))
  : [];

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * A day of the month view is named by its date and how many events it has. The events drawn in
 * it are buttons with names of their own, but axe takes their text for the day's label.
 */
const NAMED_BY_DATE = /^<div class="gn-ec-day[ "]/;

/** The violations axe finds in the grids and pop-ups on the page, one line each. */
async function audit(
  page: Page,
  include = ['.gn-root'],
  disabled: string[] = [],
): Promise<string[]> {
  // a pop-up fading in has its text at part opacity: contrast is checked once it is shown
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        // spinners and skeleton rows never end
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  let builder = new AxeBuilder({ page }).withTags(TAGS).disableRules(disabled);
  for (const sel of include) builder = builder.include(sel);
  const { violations } = await builder.analyze();
  const found = violations
    .map((v) =>
      v.id === 'label-content-name-mismatch'
        ? { ...v, nodes: v.nodes.filter((n) => !NAMED_BY_DATE.test(n.html)) }
        : v,
    )
    .filter((v) => v.nodes.length);
  return found.map(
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
    await openContent(page, story);
    await page.waitForTimeout(300);
    expect(await audit(page, [contentOf(story).root])).toEqual([]);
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

  test('the date tree of the filter popup: a tree from the keyboard', async ({ page }) => {
    const grid = await openStory(page, 'more--date-tree-filter');
    const head = grid.locator('.gn-header-leaf[data-col-id="date"]');
    await head.hover();
    await head.locator('.gn-filter-btn').click({ force: true });
    const tree = grid.locator('.gn-filter-menu [role="tree"]');
    await expect(tree).toBeVisible();
    const item = (node: string) => tree.locator(`[role="treeitem"][data-node="${node}"]`);
    await item('2024').focus();
    await page.keyboard.press('ArrowRight');
    await expect(item('2024')).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(item('2024-1')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(item('2024-1')).toHaveAttribute('aria-checked', 'false');
    await expect(item('2024')).toHaveAttribute('aria-checked', 'mixed');
    expect(await audit(page, ['.gn-filter-menu'])).toEqual([]);
    await page.keyboard.press('ArrowLeft');
    await expect(item('2024')).toBeFocused();
    await grid.locator('.gn-fm-apply').click();
    await expect(grid.locator('.gn-filter-menu')).toHaveCount(0);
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

  test('Column width… opens a dialog that sets the width, by keys alone', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const head = grid.locator('.gn-header-leaf.gn-sortable').first();
    await head.click({ button: 'right' });
    await page.locator('.gn-menu-item[data-id="columnWidth"]').click();
    const dialog = grid.locator('.gn-width-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(dialog.locator('input')).toBeFocused();
    expect(await audit(page, ['.gn-width-dialog'])).toEqual([]);
    await page.keyboard.press('Control+A');
    await page.keyboard.type('234');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await head.boundingBox())!.width).toBeCloseTo(234, 0);
    await expect(grid.locator('.gn-live')).toHaveText(/234 pixels wide/);
  });

  test('a right click on a row handle moves the row without a drag', async ({ page }) => {
    const grid = await openStory(page, 'data--group-tree-pivot', { mode: 'tree', rowDrag: true });
    // Platform, the first of three teams under Engineering
    const first = grid.locator('.gn-body .gn-row[data-r="2"]');
    const name = await first.locator('.gn-cell').first().textContent();
    await first.locator('.gn-row-drag').click({ button: 'right' });
    const menu = page.locator('.gn-menu').first();
    await expect(menu.locator('.gn-menu-item[data-id="moveRowUp"]')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(await audit(page, ['.gn-menu'])).toEqual([]);
    await menu.locator('.gn-menu-item[data-id="moveRowDown"]').click();
    await expect(grid.locator('.gn-live')).toHaveText(/^Row moved to position \d+ of \d+$/);
    await expect(first.locator('.gn-cell').first()).not.toHaveText(name!);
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

// The theme presets (gridnova/themes/*.css), light and dark. Every story once per preset in
// Chromium (the colours are the same in every engine); the parts tests, which open each kind
// of pop-up, in every browser.
const PRESETS = ['ledger', 'paper', 'ticker'].flatMap((name) => [
  `gn-theme-${name}`,
  `gn-theme-${name} gn-theme-dark`,
]);

/**
 * Stories that set text or header colours of their own, picked for a light theme: they fail on any dark surface, the built-in gn-theme-dark included.
 */
const LIGHT_ONLY = [
  'more--theming',
  // cell formats and rich text in hex colours, which the exported files need
  'excel--excel-round-trip',
  'data-grid-import-export-excel-export--styles-and-dropdowns',
  'data-grid-import-export-pdf-export--cell-formats',
  'data-grid-rendering-links-rich-text--rich-text',
  'spreadsheet-cell-formats--basic',
  'spreadsheet-cell-formats--try-it',
];

test.describe('theme presets', () => {
  for (const theme of PRESETS) {
    test.describe(theme, () => {
      test.describe('stories', () => {
        // for the group, not in each test: a skipped test then opens no page
        test.skip(
          ({ browserName }) => browserName !== 'chromium',
          'every story per preset in Chromium only',
        );
        for (const story of stories) {
          test(`${story.title} / ${story.name}`, async ({ page }) => {
            test.skip(
              theme.includes('gn-theme-dark') && LIGHT_ONLY.includes(story.id),
              'the story sets light colours of its own',
            );
            const content = await openContent(page, story, { gridTheme: theme });
            await expect(content).toHaveClass(new RegExp(theme.replace(' ', '.*')));
            await page.waitForTimeout(300);
            expect(await audit(page, [contentOf(story).root])).toEqual([]);
          });
        }
      });

      // the parts, in three tests: one would pass Firefox's and WebKit's time limit
      const panels = (page: Page) =>
        openStory(
          page,
          'grid--playground',
          {
            toolbar: 'built-in',
            statusBar: true,
            sidePanel: true,
            groupPanel: true,
            pagination: true,
            checkboxColumn: true,
            pinnedColumns: true,
            columnGroups: 'groups',
          },
          { gridTheme: theme },
        );

      test('toolbar, group panel, side panel, pager and status bar', async ({ page }) => {
        test.slow();
        const grid = await panels(page);
        await expect(grid.locator('.gn-side-body')).toBeVisible();
        await expect(grid.locator('.gn-toolbar')).toBeVisible();
        await expect(grid.locator('.gn-pager')).toBeVisible();
        await page.waitForTimeout(300);
        expect(await audit(page)).toEqual([]);
      });

      test('filter builder dialog, filter popup and header menu', async ({ page }) => {
        test.slow();
        const grid = await panels(page);
        await grid.locator('.gn-toolbar-button[data-id="filterBuilder"]').click();
        await expect(grid.locator('.gn-filter-builder')).toBeVisible();
        expect(await audit(page, ['.gn-filter-builder'])).toEqual([]);
        await page.keyboard.press('Escape');

        const head = grid.locator('.gn-header-leaf.gn-sortable').nth(2);
        await head.hover();
        await head.locator('.gn-filter-btn').click({ force: true });
        await expect(grid.locator('.gn-filter-menu')).toBeVisible();
        expect(await audit(page, ['.gn-filter-menu'])).toEqual([]);
        await page.keyboard.press('Escape');
        await head.click({ button: 'right' });
        await expect(page.locator('.gn-menu').first()).toBeVisible();
        expect(await audit(page, ['.gn-menu'])).toEqual([]);
      });

      test('editors, drop-down, calendar and chart', async ({ page }) => {
        test.slow();
        const editing = await openStory(page, 'editing--editing', {}, { gridTheme: theme });
        const at = (col: string) =>
          editing.locator(`.gn-body .gn-row[data-r="1"] .gn-cell[data-col-id="${col}"]`);
        await at('customer').dblclick();
        await expect(editing.locator('.gn-editor').first()).toBeVisible();
        expect(await audit(page, ['.gn-editor'])).toEqual([]);
        await page.keyboard.press('Escape');
        await at('region').dblclick();
        await expect(editing.locator('.gn-list').first()).toBeVisible();
        expect(await audit(page, ['.gn-list'])).toEqual([]);
        await page.keyboard.press('Escape');
        await at('date').dblclick();
        await expect(editing.locator('.gn-calendar').first()).toBeVisible();
        expect(await audit(page, ['.gn-calendar'])).toEqual([]);
        await page.keyboard.press('Escape');

        // a chart: its axes, legend and toolbar
        await openStory(page, 'spreadsheet--charts', {}, { gridTheme: theme });
        await page.waitForTimeout(300);
        expect(await audit(page, ['.gn-chart'])).toEqual([]);
      });
    });
  }
});

test.describe('theme presets in forced colors', () => {
  for (const theme of PRESETS.filter((t) => !t.includes('gn-theme-dark'))) {
    test(`${theme}: outlines, range and grid lines keep system colours`, async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' });
      const grid = await openStory(page, 'grid--playground', {}, { gridTheme: theme });
      test.skip(
        !(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)),
        'this browser does not emulate forced colours',
      );
      const system = await page.evaluate(() => {
        const probe = document.createElement('div');
        document.body.appendChild(probe);
        const of = (c: string) => {
          probe.style.color = c;
          return getComputedStyle(probe).color;
        };
        const out = { highlight: of('Highlight'), gray: of('GrayText') };
        probe.remove();
        return out;
      });
      const style = (sel: string, prop: string) =>
        grid
          .locator(sel)
          .first()
          .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
      // the theme's own rules (no vertical lines, a shadow for a border) step aside
      expect(await style('.gn-body .gn-cell', 'border-right-color')).toBe(system.gray);
      expect(await grid.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid');
      expect(await grid.evaluate((el) => getComputedStyle(el).borderTopColor)).not.toBe(
        'rgba(0, 0, 0, 0)',
      );
      await grid.locator('.gn-body .gn-row[data-r="1"] .gn-cell[data-c="3"]').click();
      expect(await style('.gn-range-single', 'border-top-color')).toBe(system.highlight);
      expect(await style('.gn-range-single', 'border-top-width')).toBe('2px');
      await page.keyboard.press('Shift+ArrowDown');
      expect(await style('.gn-cell-range:not(.gn-cell-range-active)', 'background-color')).toBe(
        system.highlight,
      );
    });
  }
});

test.describe('link cells', () => {
  // a link in a cell, in the default theme and every preset (light and dark)
  for (const theme of ['', ...PRESETS]) {
    test(`links ${theme || 'default theme'}`, async ({ page, browserName }) => {
      test.skip(theme !== '' && browserName !== 'chromium', 'presets in Chromium only');
      const grid = await openStory(
        page,
        'spreadsheet--spreadsheet',
        { sheet: 'orders', links: true, conditionalFormats: false },
        theme ? { gridTheme: theme } : {},
      );
      await grid.evaluate((root) => {
        root.querySelector<HTMLElement>('.gn-scroller')!.scrollLeft = 5000;
      });
      await expect(grid.locator('a.gn-link').first()).toBeVisible();
      // a focused and a selected link cell too
      await grid.locator('a.gn-link').first().click();
      await page.waitForTimeout(300);
      // the sheet's own light cell formats fail on a dark surface: there, the links only
      expect(await audit(page, theme.includes('dark') ? ['.gn-link'] : ['.gn-root'])).toEqual([]);
    });
  }
});
