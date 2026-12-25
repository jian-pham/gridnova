import { expect, test, type Locator, type Page } from '@playwright/test';
import { box, cell, center, drag, header, openStory, watchErrors } from './support';

/** Display row indexes of the body rows in the page. */
async function bodyRows(grid: Locator): Promise<number[]> {
  return grid
    .locator('.gn-body .gn-pane-center .gn-row')
    .evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.r)));
}

/** Width of the scroller without its scrollbar, and the width the columns take. */
async function widths(grid: Locator): Promise<{ client: number; content: number }> {
  return grid.evaluate((root) => {
    const scroller = root.querySelector<HTMLElement>('.gn-scroller')!;
    const content = root.querySelector<HTMLElement>('.gn-content')!;
    return { client: scroller.clientWidth, content: content.getBoundingClientRect().width };
  });
}

async function scrollGrid(grid: Locator, to: { top?: number; left?: number }): Promise<void> {
  await grid.evaluate((root, to) => {
    const s = root.querySelector<HTMLElement>('.gn-scroller')!;
    if (to.top !== undefined) s.scrollTop = to.top;
    if (to.left !== undefined) s.scrollLeft = to.left;
  }, to);
  // the grid repaints on the next frame after the scroll event
  await grid
    .page()
    .evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** The display column index of a header. */
async function colIndex(grid: Locator, text: string): Promise<number> {
  return Number(await header(grid, text).getAttribute('data-c'));
}

/** Texts of a column's cells in the body rows in the page, top to bottom. */
async function columnTexts(grid: Locator, col: number): Promise<string[]> {
  return grid.locator('.gn-body .gn-row').evaluateAll(
    (rows, col) =>
      rows
        .map((r) => ({
          r: Number((r as HTMLElement).dataset.r),
          cell: r.querySelector<HTMLElement>(`.gn-cell[data-c="${col}"]`),
        }))
        .filter((x) => x.cell)
        .sort((a, b) => a.r - b.r)
        .map((x) => x.cell!.textContent!.trim()),
    col,
  );
}

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = watchErrors(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

test.describe('scrolling', () => {
  test('vertical scroll renders only the rows in view', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground'); // 10,000 rows
    const first = await bodyRows(grid);
    expect(Math.min(...first)).toBe(0);
    expect(first.length).toBeGreaterThan(5);
    expect(first.length).toBeLessThan(60);
    const scrollHeight = await grid.evaluate(
      (r) => r.querySelector<HTMLElement>('.gn-scroller')!.scrollHeight,
    );
    expect(scrollHeight).toBeGreaterThan(10_000 * 30);

    await scrollGrid(grid, { top: 170_000 }); // about row 5,000
    await expect.poll(async () => Math.min(...(await bodyRows(grid)))).toBeGreaterThan(4_900);
    const later = await bodyRows(grid);
    expect(later.length).toBeLessThan(60);
    // the rows drawn are the rows on screen
    const row = grid
      .locator(`.gn-body .gn-pane-center .gn-row[data-r="${Math.min(...later) + 8}"]`)
      .first();
    const rowBox = await box(row);
    const gridBox = await box(grid);
    expect(rowBox.y).toBeGreaterThan(gridBox.y);
    expect(rowBox.y + rowBox.height).toBeLessThan(gridBox.y + gridBox.height);
    await expect(row).toContainText(/SO-00\d{4}/);
  });

  test('pinned columns stay while the center scrolls sideways', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 720 });
    const grid = await openStory(page, 'grid--playground', {
      pinnedColumns: true,
      pinnedRows: true,
    });
    const order = header(grid, 'Order');
    const status = header(grid, 'Status');
    const customer = header(grid, 'Customer');
    const [o0, s0, c0] = [await box(order), await box(status), await box(customer)];
    const gridBox = await box(grid);
    // Status is pinned right: its right edge is at the grid's right, before the scrollbar
    expect(s0.x + s0.width).toBeGreaterThan(gridBox.x + gridBox.width - 30);

    await scrollGrid(grid, { left: 300 });
    const [o1, s1, c1] = [await box(order), await box(status), await box(customer)];
    expect(o1.x).toBeCloseTo(o0.x, 0);
    expect(s1.x).toBeCloseTo(s0.x, 0);
    expect(c1.x).toBeCloseTo(c0.x - 300, 0);
    // the pinned body cells follow their header, the center ones scroll under them
    const firstOrder = cell(grid, 0, await colIndex(grid, 'Order'));
    expect((await box(firstOrder)).x).toBeCloseTo(o1.x, 0);
  });
});

test.describe('refused actions', () => {
  const story = 'data-grid-editing-validation--refused';

  /** How far the grid goes from its place, and what else changes, while `act` is refused. */
  async function watch(page: Page, grid: Locator, act: () => Promise<unknown>) {
    await grid.evaluate((root) => {
      const at = () => root.getBoundingClientRect();
      const start = at();
      const page = document.scrollingElement!;
      const seen = { left: 0, right: 0, size: 0, overflow: 0, tip: [] as number[], border: '' };
      (window as unknown as { seen: typeof seen }).seen = seen;
      const look = () => {
        const now = at();
        seen.left = Math.max(seen.left, start.x - now.x);
        seen.right = Math.max(seen.right, now.x - start.x);
        seen.size = Math.max(seen.size, Math.abs(now.width - start.width));
        seen.overflow = Math.max(seen.overflow, page.scrollWidth - page.clientWidth);
        // noted here: a slow browser may be asked only after the shake is over
        if (root.classList.contains('gn-shake'))
          seen.border = getComputedStyle(root).borderTopColor;
        const tip = root.querySelector('.gn-tooltip');
        if (tip) seen.tip.push(tip.getBoundingClientRect().x);
        requestAnimationFrame(look);
      };
      look();
    });
    await act();
    const seen = () =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              seen: {
                left: number;
                right: number;
                size: number;
                overflow: number;
                tip: number[];
                border: string;
              };
            }
          ).seen,
      );
    await expect.poll(async () => (await seen()).border).not.toBe('');
    await expect(grid).not.toHaveClass(/gn-shake/);
    return seen();
  }

  test('a refused save shakes the grid and leaves its message still', async ({ page }) => {
    const grid = await openStory(page, story);
    const before = await box(grid);
    const seen = await watch(page, grid, () =>
      page.getByRole('button', { name: 'Save', exact: true }).click(),
    );
    // a slow browser draws few of its frames, so not how far it got
    expect(seen.left).toBeGreaterThan(0);
    expect(seen.left).toBeLessThanOrEqual(8.01);
    expect(seen.right).toBeLessThan(0.1);
    expect(seen.size).toBeLessThan(0.1);
    expect(seen.overflow).toBe(0);
    await expect(grid.locator('.gn-tooltip')).toHaveText('The price is fixed');
    expect(Math.max(...seen.tip) - Math.min(...seen.tip)).toBeLessThan(0.1);
    expect((await box(grid)).x).toBeCloseTo(before.x, 1);
  });

  test('with reduced motion the grid stays still and its border tells', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const grid = await openStory(page, story);
    const before = await grid.evaluate((root) => getComputedStyle(root).borderTopColor);
    const seen = await watch(page, grid, () =>
      page.getByRole('button', { name: 'shake()' }).click(),
    );
    expect(seen.border).not.toBe(before);
    expect(seen.left).toBe(0);
  });
});

test.describe('column sizing', () => {
  test('fitColumns fills the width and follows the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 720 });
    const grid = await openStory(page, 'grid--playground');
    for (const width of [1600, 1200, 1500]) {
      await page.setViewportSize({ width, height: 720 });
      await expect
        .poll(async () => {
          const w = await widths(grid);
          return Math.abs(w.content - w.client);
        })
        .toBeLessThan(1);
      const w = await widths(grid);
      expect(w.client).toBeGreaterThan(width - 80);
      // the last header ends at the right edge of the scroller
      const last = grid.locator('.gn-header .gn-header-leaf').last();
      const lastBox = await box(last);
      const scroller = await box(grid.locator('.gn-scroller'));
      const right = scroller.x + (await widths(grid)).client;
      expect(Math.abs(lastBox.x + lastBox.width - right)).toBeLessThan(2);
    }
  });

  test('scrollbarGutter keeps the widths when added rows make the grid scroll', async ({
    page,
  }) => {
    const grid = await openStory(page, 'data-grid-columns-sizing--scrollbar-gutter');
    const scrolls = () =>
      grid.locator('.gn-scroller').evaluate((s) => s.scrollHeight > s.clientHeight);
    const width = async () => (await box(header(grid, 'Customer'))).width;
    const before = await width();
    expect(await scrolls()).toBe(false);
    while (!(await scrolls())) await page.getByRole('button', { name: '+ Add 5 rows' }).click();
    expect(await width()).toBe(before);
    // a full grid scrolls either way, so without the option its room is the same
    await page.getByRole('button', { name: 'auto', exact: true }).click();
    expect(await width()).toBeCloseTo(before, 0);
  });

  for (const gutter of ['auto', 'stable'])
    test(`a zoomed page brings only the scrollbar that is needed, gutter ${gutter}`, async ({
      page,
    }) => {
      const grid = await openStory(page, 'data-grid-columns-sizing--scrollbar-gutter');
      await page.getByRole('button', { name: gutter, exact: true }).click();
      const wrong = (many: boolean) =>
        grid.evaluate(
          async (root, { many, stable }) => {
            const s = root.querySelector<HTMLElement>('.gn-scroller')!;
            const content = root.querySelector<HTMLElement>('.gn-content')!;
            // scrollbars that lie over the content take no room
            const probe = document.createElement('div');
            probe.style.cssText = 'width: 50px; height: 50px; overflow: scroll; position: absolute';
            document.body.append(probe);
            const takesRoom = probe.offsetWidth > probe.clientWidth;
            probe.remove();
            const found: string[] = [];
            for (const zoom of [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5]) {
              document.body.style.setProperty('zoom', String(zoom));
              for (let width = 700; width < 702; width += 0.3) {
                root.style.width = `${width}px`;
                // the grid follows its size in the next frame
                for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
                const at = `${width.toFixed(1)} at ${zoom}`;
                if (s.offsetHeight > s.clientHeight) found.push(`horizontal, ${at}`);
                if (s.offsetWidth > s.clientWidth !== (takesRoom && (many || stable)))
                  found.push(`vertical, ${at}`);
                if (parseFloat(content.style.width) !== s.clientWidth) found.push(`gap, ${at}`);
              }
            }
            document.body.style.removeProperty('zoom');
            return found;
          },
          { many, stable: gutter === 'stable' },
        );
      expect(await wrong(false)).toEqual([]);
      const scrolls = () =>
        grid.locator('.gn-scroller').evaluate((s) => s.scrollHeight > s.clientHeight + 50);
      while (!(await scrolls())) await page.getByRole('button', { name: '+ Add 5 rows' }).click();
      expect(await wrong(true)).toEqual([]);
    });

  test('the header of the focused column keeps its colour while rows are added', async ({
    page,
  }) => {
    const grid = await openStory(page, 'data-grid-columns-sizing--scrollbar-gutter');
    await cell(grid, 0, 1).click();
    const active = grid.locator('.gn-header-leaf.gn-header-active');
    await expect(active).toHaveCount(1);
    await active.evaluate((h) => Promise.all(h.getAnimations().map((a) => a.finished)));
    const add = page.getByRole('button', { name: '+ Add 5 rows' });
    const colours = await add.evaluate(async (button: HTMLElement) => {
      const colour = () =>
        getComputedStyle(document.querySelector('.gn-header-leaf.gn-header-active')!)
          .backgroundColor;
      const seen = [colour()];
      button.click();
      for (let i = 0; i < 15; i++) {
        seen.push(colour());
        await new Promise(requestAnimationFrame);
      }
      return [...new Set(seen)];
    });
    expect(colours).toHaveLength(1);
  });

  test('the vertical scrollbar begins below the header', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium shortens the track of a scrollbar');
    const grid = await openStory(page, 'grid--playground');
    const scroller = grid.locator('.gn-scroller');
    const top = () => scroller.evaluate((s) => s.scrollTop);
    const { x, y, room, header, height } = await scroller.evaluate((s: HTMLElement) => {
      const at = s.getBoundingClientRect();
      const header = s.querySelector('.gn-header')!.getBoundingClientRect().height;
      return {
        x: at.right,
        y: at.top,
        room: s.offsetWidth - s.clientWidth,
        header,
        height: at.height,
      };
    });
    test.skip(!room, 'its scrollbars take no room here');
    // beside the rows a press on the track goes on by a page
    await page.mouse.click(x - room / 2, y + height * 0.7);
    await expect.poll(top).toBeGreaterThan(0);
    await scroller.evaluate((s) => (s.scrollTop = s.scrollHeight));
    const end = await top();
    // beside the header there is no track, so nothing scrolls back
    await page.mouse.click(x - room / 2, y + header / 2);
    await page.waitForTimeout(300);
    expect(await top()).toBe(end);
  });

  test('dragging a header edge resizes the column and its cells', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const customer = header(grid, 'Customer');
    const before = await box(customer);
    const handle = customer.locator('.gn-resize');
    const hb = await box(handle);
    await drag(page, center(hb), { x: center(hb).x + 120, y: center(hb).y });
    const after = await box(customer);
    expect(after.width).toBeGreaterThan(before.width + 100);
    expect(after.width).toBeLessThan(before.width + 140);
    const c = cell(grid, 0, await colIndex(grid, 'Customer'));
    expect((await box(c)).width).toBeCloseTo(after.width, 0);
    // the columns now overflow the width: the grid scrolls sideways instead of squeezing
    const w = await widths(grid);
    expect(w.content).toBeGreaterThanOrEqual(w.client - 1);
  });
});

test.describe('sorting and filtering', () => {
  test('clicking a header sorts, again sorts descending', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const qty = header(grid, 'Qty');
    const ci = await colIndex(grid, 'Qty');
    const numbers = async () => (await columnTexts(grid, ci)).map(Number);

    await qty.click();
    await expect(qty.locator('.gn-sort-asc')).toBeVisible();
    let values = await numbers();
    expect(values.length).toBeGreaterThan(5);
    expect(values).toEqual([...values].sort((a, b) => a - b));

    await qty.click();
    await expect(qty.locator('.gn-sort-desc')).toBeVisible();
    values = await numbers();
    expect(values).toEqual([...values].sort((a, b) => b - a));
    await expect(page.locator('.sb-log')).toContainText('"dir":"desc"');
  });

  test('typing in the filter row filters the rows', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const ci = await colIndex(grid, 'Qty');
    // the filter cell under the Qty header
    const hx = (await box(header(grid, 'Qty'))).x;
    const cells = grid.locator('.gn-filter-cell');
    let input: Locator | undefined;
    for (let i = 0; i < (await cells.count()); i++) {
      if (Math.abs((await box(cells.nth(i))).x - hx) < 1) input = cells.nth(i).locator('input');
    }
    expect(input, 'a filter input under Qty').toBeDefined();
    await input!.fill('>15');
    await expect(page.locator('.sb-log')).toContainText('filterChanged');
    await expect
      .poll(async () => (await columnTexts(grid, ci)).map(Number).every((n) => n > 15))
      .toBe(true);
    expect((await columnTexts(grid, ci)).length).toBeGreaterThan(5);
  });

  test('the filter popup filters by the values picked', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const region = header(grid, 'Region');
    await region.hover();
    await region.locator('.gn-filter-btn').click();
    const popup = grid.locator('.gn-filter-menu');
    await expect(popup).toBeVisible();
    // the popup is inside the page, under its header
    const pb = await box(popup);
    expect(pb.width).toBeGreaterThan(100);
    expect(pb.y).toBeGreaterThanOrEqual((await box(region)).y);

    await popup.locator('.gn-fm-all input').uncheck();
    await popup.locator('.gn-fm-item', { hasText: 'North' }).locator('input').check();
    await popup.locator('.gn-fm-apply, .gn-btn-primary').first().click();
    await expect(popup).toBeHidden();

    const texts = await columnTexts(grid, await colIndex(grid, 'Region'));
    expect(texts.length).toBeGreaterThan(5);
    expect(new Set(texts)).toEqual(new Set(['North']));
    await expect(region).toHaveClass(/gn-filtered/);
  });
});

test.describe('editing', () => {
  test('Enter edits a cell and Enter commits it', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing');
    const c = cell(grid, 0, await colIndex(grid, 'Customer'));
    await c.click();
    await page.keyboard.press('Enter');
    const editor = grid.locator('.gn-editor input, input.gn-editor').first();
    await expect(editor).toBeFocused();
    // the editor sits on the cell
    const eb = await box(editor);
    const cb = await box(c);
    expect(Math.abs(eb.y - cb.y)).toBeLessThan(cb.height);
    await editor.fill('Playwright Ltd');
    await page.keyboard.press('Enter');
    await expect(editor).toBeHidden();
    await expect(c).toHaveText('Playwright Ltd');
    await expect(c).toHaveClass(/gn-cell-changed/);
    await expect(page.locator('.sb-toolbar')).toContainText('1 changed');
  });

  /** Opens the cell's editor with Enter, types `value` and presses Enter. */
  async function typeInto(page: Page, c: Locator, value: string): Promise<Locator> {
    await c.click();
    await page.keyboard.press('Enter');
    const editor = page.locator('.gn-editor input, input.gn-editor').first();
    await expect(editor).toBeFocused();
    await editor.fill(value);
    await page.keyboard.press('Enter');
    return editor;
  }

  test('the editor refuses a bad value by default', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing');
    const c = cell(grid, 0, await colIndex(grid, 'Qty'));
    const old = (await c.textContent())!.trim();
    const editor = await typeInto(page, c, '3');
    // the editor stays open and marked
    await expect(editor).toBeFocused();
    await expect(grid.locator('.gn-editor-invalid')).toBeVisible();
    await expect(page.locator('.sb-log')).toContainText('validationError qty');
    await expect(page.locator('.sb-log')).toContainText('(rejected)');
    await page.keyboard.press('Escape');
    await expect(editor).toBeHidden();
    await expect(c).toHaveText(old);
    await expect(c).not.toHaveClass(/gn-cell-invalid/);
  });

  test('in highlight mode a bad value marks the cell and shows a tooltip', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing', {
      validationMode: 'highlight',
    });
    const c = cell(grid, 0, await colIndex(grid, 'Qty'));
    await typeInto(page, c, '3');
    await expect(c).toHaveText('3');
    await expect(c).toHaveClass(/gn-cell-invalid/);
    // the keyboard is on the cell, so its message shows without hovering
    const tip = grid.locator('.gn-tooltip.gn-tooltip-error');
    await expect(tip).toBeVisible();
    await expect(tip).toContainText('even');
    const tb = await box(tip);
    const cb = await box(c);
    expect(tb.width).toBeGreaterThan(20);
    // next to its cell, not somewhere else in the page
    expect(Math.abs(tb.y - (cb.y + cb.height))).toBeLessThan(cb.height * 2);
    await expect(page.locator('.sb-log')).toContainText('validationError qty');
  });
});

test('a refused save goes to the first error, says why, and is ready to type', async ({ page }) => {
  const grid = await openStory(page, 'data-grid-editing-change-tracking-saving--first-error');
  const qty = (id: number) => grid.locator(`[data-row-id="${id}"] [data-col-id="qty"]`);
  const tip = grid.locator('.gn-tooltip.gn-tooltip-error');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(tip).toHaveText('Only 100 in stock, 500 ordered');
  await expect(qty(25)).toBeInViewport();
  const tb = await box(tip);
  const cb = await box(qty(25));
  expect(Math.abs(tb.y - (cb.y + cb.height))).toBeLessThan(cb.height * 2);
  await page.keyboard.type('50');
  await page.keyboard.press('Enter');
  // corrected: on to the next one, without saving in between
  await expect(tip).toHaveText('Only 100 in stock, 250 ordered');
  await page.keyboard.type('60');
  await page.keyboard.press('Enter');
  await expect(tip).toHaveText('Only 100 in stock, 120 ordered');
  await page.keyboard.type('70');
  await page.keyboard.press('Enter');
  await expect(tip).toBeHidden();
  await save.click();
  await expect(page.locator('.sb-log')).toContainText('saved 3');
});

test.describe('editor ring', () => {
  test('lies over the header and the pinned columns, and is cut where the cell scrolls under', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 600 });
    const grid = await openStory(page, 'grid--playground', { pinnedColumns: true, editable: true });
    const c = cell(grid, 0, await colIndex(grid, 'Customer'));
    await c.click();
    await page.keyboard.press('Enter');
    const ring = grid.locator('.gn-editor-ring');
    await expect(ring).toBeVisible();
    const editor = grid.locator('.gn-editor').first();
    await expect(editor).toHaveClass(/gn-editor-ringed/);
    // on the editor's box, on a layer over the header and the pinned Order column
    const rb = await box(ring);
    const eb = await box(editor);
    expect(Math.abs(rb.x - eb.x)).toBeLessThan(1);
    expect(Math.abs(rb.y - eb.y)).toBeLessThan(1);
    // it reaches over the header (the filter row) and is drawn on a layer above it
    const filterRow = await box(grid.locator('.gn-header'));
    expect(rb.y).toBeLessThan(filterRow.y + filterRow.height);
    const layer = await ring.evaluate((r) => ({
      z: Number(getComputedStyle(r).zIndex),
      afterScroller: r.previousElementSibling?.classList.contains('gn-scroller'),
      border: getComputedStyle(r).borderTopWidth,
    }));
    expect(layer).toEqual({ z: 4, afterScroller: true, border: '2px' });
    const order = await box(header(grid, 'Order'));
    expect(rb.x).toBeLessThan(order.x + order.width + 2);

    // half under the header: the layer stays, cut flat at the header's bottom edge
    await scrollGrid(grid, { top: eb.height / 2 });
    await expect(ring).toBeVisible();
    await expect(editor).toHaveClass(/gn-editor-ringed/);
    const cut = await ring.evaluate((r) => {
      const m = /polygon\(\S+px (\S+)px/.exec(getComputedStyle(r).clipPath);
      return { clipTop: m ? Number(m[1]) : NaN, top: r.getBoundingClientRect().top };
    });
    const headerBottom = (await box(grid.locator('.gn-header'))).y + filterRow.height;
    expect(cut.clipTop).toBeGreaterThan(0);
    expect(Math.abs(cut.top + cut.clipTop - headerBottom)).toBeLessThan(1.5);

    // scrolled out of view: the layer hides
    await scrollGrid(grid, { top: eb.height * 4 });
    await expect(ring).toBeHidden();
    await expect(editor).not.toHaveClass(/gn-editor-ringed/);

    await page.keyboard.press('Escape');
    await expect(grid.locator('.gn-editor-ring')).toHaveCount(0);
  });

  test('is cut at the pinned pane when the editor is mostly under it', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing');
    const c = cell(grid, 0, await colIndex(grid, 'Customer'));
    await c.dblclick();
    const ring = grid.locator('.gn-editor-ring');
    await expect(ring).toBeVisible();
    const pane = await box(grid.locator('.gn-pane-left').first());
    const cb = await box(c);
    // scroll until 70% of the cell is under the pinned status and check columns
    await scrollGrid(grid, { left: cb.x - (pane.x + pane.width) + cb.width * 0.7 });
    await expect(ring).toBeVisible();
    const cut = await ring.evaluate((r) => {
      const m = /polygon\((\S+)px \S+px, (\S+)px/.exec(getComputedStyle(r).clipPath);
      return { left: Number(m?.[1]), right: Number(m?.[2]), x: r.getBoundingClientRect().left };
    });
    // cut flat at the pane's right edge, and the part beside it keeps its ring
    expect(Math.abs(cut.x + cut.left - (pane.x + pane.width))).toBeLessThan(1.5);
    expect(cut.right).toBeGreaterThan(cut.left);
    await page.keyboard.press('Escape');
  });

  test('follows the focused editor in full-row editing', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing', { editType: 'row' });
    await cell(grid, 0, await colIndex(grid, 'Customer')).dblclick();
    const ring = grid.locator('.gn-editor-ring');
    await expect(ring).toBeVisible();
    await expect(ring).toHaveClass(/gn-editor-ring-row/);
    const onFocused = async () => {
      const editor = page
        .locator(':focus')
        .locator('xpath=ancestor-or-self::*[contains(@class,"gn-editor")][1]');
      await expect(editor).toHaveClass(/gn-editor-ringed/);
      const rb = await box(ring);
      const eb = await box(editor);
      expect(Math.abs(rb.x - eb.x)).toBeLessThan(1);
      expect(Math.abs(rb.width - eb.width)).toBeLessThan(1);
      return rb.x;
    };
    const first = await onFocused();
    // focus moved by a click (focusin)
    await cell(grid, 0, await colIndex(grid, 'Qty'))
      .locator('.gn-editor')
      .focus();
    await expect.poll(async () => (await box(ring)).x).not.toBe(first);
    const qty = await onFocused();
    // and by Tab
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await box(ring)).x).not.toBe(qty);
    await onFocused();
    // only the focused editor is ringed
    await expect(grid.locator('.gn-editor-ringed')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(grid.locator('.gn-editor-ring')).toHaveCount(0);
  });

  test('shows the whole border of the editors in the first row, and keeps their text still', async ({
    page,
  }) => {
    const grid = await openStory(page, 'editing--editing', { editType: 'row' });
    const customer = cell(grid, 0, await colIndex(grid, 'Customer'));
    await customer.dblclick();
    const editor = customer.locator('.gn-editor');
    const qty = cell(grid, 0, await colIndex(grid, 'Qty')).locator('.gn-editor');
    await expect(editor).toHaveClass(/gn-editor-ringed/);

    const headerBox = await box(grid.locator('.gn-header').first());
    const qb = await box(qty);
    const cb = await box(qty.locator('xpath=..'));
    expect(qb.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 0.1);
    expect(Math.abs(qb.y + qb.height - (cb.y + cb.height))).toBeLessThan(0.1);

    // where the text starts: the border and the padding
    const inset = () =>
      editor.evaluate((e) => {
        const s = getComputedStyle(e);
        return parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft);
      });
    const focused = await inset();
    await qty.focus();
    await expect(editor).not.toHaveClass(/gn-editor-ringed/);
    expect(await inset()).toBe(focused);
    await page.keyboard.press('Escape');
  });
});

test.describe('drop-downs', () => {
  test('the select editor opens with the cell; arrows, Enter and Escape work in it', async ({
    page,
  }) => {
    const grid = await openStory(page, 'editing--editing');
    const c = cell(grid, 1, await colIndex(grid, 'Region'));
    const before = (await c.textContent())!.trim();
    await c.dblclick();
    const editor = grid.locator('.gn-editor-select');
    await expect(editor).toBeFocused();
    const list = grid.locator('.gn-list');
    await expect(list).toBeVisible();
    await expect(list.locator('.gn-active')).toHaveText(before);
    // its list is drawn over the rows below, on the grid root
    expect(await list.evaluate((l) => l.parentElement?.classList.contains('gn-root'))).toBe(true);
    // Escape cancels (a native select kept it from the grid)
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Escape');
    await expect(grid.locator('.gn-editor')).toHaveCount(0);
    await expect(list).toHaveCount(0);
    await expect(c).toHaveText(before);
    // typing a letter on the cell opens it on the first choice it begins; Enter saves
    await c.click();
    await page.keyboard.press('n');
    await expect(editor).toHaveText('North');
    await page.keyboard.press('Enter');
    await expect(grid.locator('.gn-editor')).toHaveCount(0);
    await expect(c).toHaveText('North');
  });

  test('the filter row drop-down filters, by mouse and by keys', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const sel = grid.locator('.gn-filter-select').first();
    await sel.click();
    await grid.locator('.gn-list .gn-list-option', { hasText: 'South' }).click();
    await expect(grid.locator('.gn-list')).toHaveCount(0);
    await expect(sel).toHaveText('South');
    const region = await colIndex(grid, 'Region');
    await expect(cell(grid, 0, region)).toHaveText('South');
    // closed, the arrows step through the choices
    await sel.focus();
    await page.keyboard.press('ArrowDown');
    await expect(sel).toHaveText('East');
    await expect(cell(grid, 0, region)).toHaveText('East');
  });
});

test.describe('pop-ups inside a transformed page', () => {
  test('the filter popup, menus and lists open where they belong', async ({ page }) => {
    // tall enough for the popup under the header: no moving up to fit
    await page.setViewportSize({ width: 1280, height: 1100 });
    const grid = await openStory(page, 'grid--playground', { cellMenu: 'app items' });
    // as on Storybook's docs page: the canvas is moved with a transform
    await grid.evaluate((root) => {
      const wrap = root.parentElement!;
      wrap.style.transform = 'translate(40px, 120px)';
    });
    const head = header(grid, 'Customer');
    await head.hover();
    await head.locator('.gn-filter-btn').click({ force: true });
    const popup = grid.locator('.gn-filter-menu');
    await expect(popup).toBeVisible();
    const hb = await box(head);
    const pb = await box(popup);
    expect(Math.abs(pb.y - (hb.y + hb.height))).toBeLessThan(3);
    expect(Math.abs(pb.x - hb.x)).toBeLessThan(3);
    // a drop-down list in it opens under its button
    const op = popup.locator('.gn-fm-op').first();
    await op.click();
    const lb = await box(grid.locator('.gn-list'));
    const ob = await box(op);
    expect(Math.abs(lb.y - (ob.y + ob.height + 2))).toBeLessThan(3);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // the cell menu opens at the pointer
    const c = cell(grid, 2, await colIndex(grid, 'Customer'));
    const cb = await box(c);
    await expect(popup).toBeHidden();
    await c.click({ button: 'right', position: { x: 10, y: 10 } });
    const menu = page.locator('.gn-menu').first();
    // where it settles: it slides in from 3 px higher, which once put it 3 px low at the end
    await menu.evaluate((m) => Promise.all(m.getAnimations().map((a) => a.finished)));
    const mb = await box(menu);
    expect(Math.abs(mb.x - (cb.x + 10))).toBeLessThan(2);
    expect(Math.abs(mb.y - (cb.y + 10))).toBeLessThan(2);
  });
});

test.describe('check boxes and radio buttons', () => {
  test('are drawn in the grid’s style, filled with the accent when checked', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const head = header(grid, 'Region');
    await head.hover();
    await head.locator('.gn-filter-btn').click({ force: true });
    const box = grid.locator('.gn-filter-menu input[type="checkbox"]').first();
    await expect(box).toBeChecked();
    const style = await box.evaluate((e) => {
      const s = getComputedStyle(e);
      const accent = getComputedStyle(e.closest('.gn-root')!)
        .getPropertyValue('--gn-accent')
        .trim();
      const probe = document.createElement('i');
      probe.style.color = accent;
      document.body.appendChild(probe);
      const want = getComputedStyle(probe).color;
      probe.remove();
      return { appearance: s.appearance, bg: s.backgroundColor, want, width: s.width };
    });
    expect(style.appearance).toBe('none');
    expect(style.bg).toBe(style.want);
    expect(style.width).toBe('16px');
  });
});

test.describe('live updates', () => {
  test('a double click opens the editor while the server pushes prices', async ({ page }) => {
    const grid = await openStory(page, 'data--live-updates', { tickMs: 50 });
    const ci = await colIndex(grid, 'Price');
    const editor = grid.locator('.gn-editor');
    // pushes write prices of the first twenty rows in place: the cells stay the same elements
    await cell(grid, 3, ci).evaluate((el) => ((el as unknown as { kept: boolean }).kept = true));
    await expect(grid.locator('.gn-cell-flash').first()).toBeVisible();
    await page.waitForTimeout(400);
    expect(
      await cell(grid, 3, ci).evaluate((el) => !!(el as unknown as { kept?: boolean }).kept),
    ).toBe(true);
    // Playwright's own double click waits for an element that stays: it used to be replaced
    // by the next push now and then; now every one opens the editor on a ticking cell
    for (let i = 0; i < 5; i++) {
      await cell(grid, i, ci).dblclick();
      await expect(editor).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(editor).toHaveCount(0);
    }
  });

  test('rows that stay in view keep their elements when a push moves them', async ({ page }) => {
    // the bench page: 2,000 rows, its grid on window.bench
    await page.goto('/__bench/index.html?rows=2000');
    await page.waitForFunction(() => (window as unknown as { benchReady?: boolean }).benchReady);
    const result = await page.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const grid = (window as any).bench.grid;
      grid.setSortModel([{ colId: 'price', dir: 'asc' }]);
      await frame();
      const rowsNow = () =>
        new Map(
          [...document.querySelectorAll<HTMLElement>('.gn-pane-center .gn-row')].map((r) => [
            r.dataset.rowId!,
            r,
          ]),
        );
      const before = rowsNow();
      const top = grid.getNodeAt(0).id;
      // the first row goes to the bottom: the others move up one place
      grid.applyTransaction({ update: [{ id: Number(top), price: 1e9 }] });
      await frame();
      const after = rowsNow();
      let kept = 0;
      let rebuilt = 0;
      for (const [id, el] of after) {
        if (!before.has(id)) continue;
        if (before.get(id) === el) kept++;
        else rebuilt++;
      }
      // each kept row is drawn where its new index puts it
      const placed = [...after.values()].every((el) => {
        const r = Number(el.dataset.r);
        return grid.getNodeAt(r).id === el.dataset.rowId;
      });
      const firstTop = after.get(String(grid.getNodeAt(0).id))!.getBoundingClientRect().top;
      const headTop = document.querySelector('.gn-body')!.getBoundingClientRect().top;
      return { kept, rebuilt, placed, gone: !after.has(String(top)), offset: firstTop - headTop };
    });
    expect(result.rebuilt).toBe(0);
    expect(result.kept).toBeGreaterThan(10);
    expect(result.placed).toBe(true);
    expect(result.gone).toBe(true);
    expect(result.offset).toBeLessThan(1);
  });

  test('the editor stays open while the server pushes prices', async ({ page }) => {
    const grid = await openStory(page, 'data--live-updates', { tickMs: 100 });
    const c = cell(grid, 2, await colIndex(grid, 'Customer'));
    await c.dblclick();
    const editor = grid.locator('.gn-editor');
    await expect(editor).toBeFocused();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Typed while live');
    // several ticks of six price updates in the first twenty rows
    const flashes = grid.locator('.gn-cell-flash');
    await expect(flashes.first()).toBeVisible();
    await page.waitForTimeout(800);
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('Typed while live');
    await page.keyboard.press('Enter');
    await expect(grid.locator('.gn-editor')).toHaveCount(0);
    await expect(c).toHaveText('Typed while live');
  });
});

test.describe('ranges', () => {
  async function selectRange(page: Page, from: Locator, to: Locator): Promise<void> {
    await drag(page, center(await box(from)), center(await box(to)));
  }

  /**
   * What the grid puts on the clipboard at Ctrl+C. Chromium reads the system clipboard (with the
   * permission); Firefox and WebKit have no such permission, so the text is read from the copy
   * event the grid filled, after it.
   */
  async function copied(page: Page, browserName: string): Promise<string> {
    if (browserName === 'chromium') return page.evaluate(() => navigator.clipboard.readText());
    return page.evaluate(() => (window as unknown as { lastCopy: string }).lastCopy);
  }

  test('dragging selects a range and Ctrl+C copies it as TSV', async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === 'chromium')
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const grid = await openStory(page, 'editing--editing');
    await page.evaluate(() =>
      window.addEventListener('copy', (e) => {
        (window as unknown as { lastCopy: string }).lastCopy =
          e.clipboardData?.getData('text/plain') ?? '';
      }),
    );
    const c0 = await colIndex(grid, 'Customer');
    await selectRange(page, cell(grid, 0, c0), cell(grid, 2, c0 + 1));
    await expect(
      grid.locator('.gn-body .gn-cell-range, .gn-body .gn-cell-range-active'),
    ).toHaveCount(6);

    await page.keyboard.press('Control+c');
    await expect(page.locator('.sb-log')).toContainText('copy');
    const text = await copied(page, browserName);
    const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line.split('\t')).toHaveLength(2);
    expect(lines[0]!.split('\t')[0]).toBe((await cell(grid, 0, c0).textContent())!.trim());
  });

  test('Ctrl+V pastes TSV from the clipboard, Ctrl+Z undoes it', async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === 'chromium')
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const grid = await openStory(page, 'editing--editing');
    const ci = await colIndex(grid, 'Customer');
    const old = [
      (await cell(grid, 4, ci).textContent())!,
      (await cell(grid, 5, ci).textContent())!,
    ];
    const tsv = 'Pasted A\t7\nPasted B\t8\n';
    await cell(grid, 4, ci).click();
    if (browserName === 'chromium') {
      await page.evaluate((t) => navigator.clipboard.writeText(t), tsv);
      await page.keyboard.press('Control+v');
    } else {
      // no clipboard permission in Firefox and WebKit: the paste event Ctrl+V would send
      // (Firefox ignores `clipboardData` in the event's constructor, so it is set on the event)
      await grid.evaluate((root, t) => {
        const data = new DataTransfer();
        data.setData('text/plain', t);
        const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'clipboardData', { value: data });
        root.dispatchEvent(e);
      }, tsv);
    }
    await expect(cell(grid, 4, ci)).toHaveText('Pasted A');
    await expect(cell(grid, 5, ci)).toHaveText('Pasted B');
    await expect(page.locator('.sb-log')).toContainText('paste 4 cells');
    await page.keyboard.press('Control+z');
    await expect(cell(grid, 4, ci)).toHaveText(old[0]!.trim());
    await expect(cell(grid, 5, ci)).toHaveText(old[1]!.trim());
  });

  test('dragging the fill handle copies the value down', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing');
    const ci = await colIndex(grid, 'Region');
    const source = cell(grid, 0, ci);
    const value = (await source.textContent())!.trim();
    await source.click();
    const knob = grid.locator('.gn-range-handle');
    await expect(knob).toBeVisible();
    const target = await box(cell(grid, 3, ci));
    await drag(page, center(await box(knob)), center(target));
    for (const r of [1, 2, 3]) {
      await expect(cell(grid, r, ci)).toHaveText(value);
      await expect(cell(grid, r, ci)).toHaveClass(/gn-cell-changed|gn-cell-range/);
    }
    await expect(page.locator('.sb-log')).toContainText('fill');
  });
});

test.describe('rows', () => {
  test('dragging a row by its handle moves it', async ({ page }) => {
    const grid = await openStory(page, 'data--group-tree-pivot', { mode: 'tree' });
    const names = () => columnTexts(grid, 0);
    const before = await names();
    expect(before.indexOf('Finance')).toBeGreaterThan(before.indexOf('Engineering'));
    const finance = grid.locator('.gn-body .gn-row', { hasText: 'Finance' });
    const engineering = grid.locator('.gn-body .gn-row', { hasText: 'Engineering' });
    const handle = finance.locator('.gn-row-drag');
    const eb = await box(engineering);
    // the top quarter of a row drops before it
    await drag(page, center(await box(handle)), { x: eb.x + eb.width / 2, y: eb.y + 3 }, 20);
    await expect(page.locator('.sb-log')).toContainText('rowsMoved 9 before 2');
    const after = await names();
    expect(after.indexOf('Finance')).toBe(after.indexOf('Engineering') - 1);
  });

  test('merged cells under a spanning row are drawn as one tall cell', async ({ page }) => {
    const grid = await openStory(page, 'grid--layouts', { layout: 'sections' });
    const rowHeight = (await box(grid.locator('.gn-body .gn-row').first())).height;
    for (const region of ['North', 'South', 'East']) {
      // bring the section row of the region to the top
      const index = await grid.evaluate((root, region) => {
        const rows = [...root.querySelectorAll<HTMLElement>('.gn-body .gn-row')];
        const hit = rows.find((r) => r.textContent?.includes(`${region} region`));
        return hit ? Number(hit.dataset.r) : -1;
      }, region);
      if (index < 0) {
        const all = ['North', 'South', 'East', 'West'];
        await scrollGrid(grid, { top: all.indexOf(region) * 7 * rowHeight });
      } else await scrollGrid(grid, { top: index * rowHeight });
      const merged = grid.locator('.gn-body .gn-cell-merged', {
        hasText: new RegExp(`^${region}$`),
      });
      await expect(merged).toBeVisible();
      const mb = await box(merged);
      expect(mb.height).toBeGreaterThan(rowHeight * 4);
      expect(mb.width).toBeGreaterThan(50);
    }
    const section = grid.locator('.gn-body .gn-cell', { hasText: /^East region$/ });
    expect((await box(section)).width).toBeGreaterThan(300);
  });
});

test.describe('tooltips', () => {
  test('a cut-off cell shows its text on hover, a computed tooltip its own', async ({ page }) => {
    const grid = await openStory(page, 'grid--column-types', { tooltipDelay: 0 });
    const tip = grid.locator('.gn-tooltip');
    const ci = await colIndex(grid, 'Customer');
    // the first Customer cell whose text does not fit
    const row = await grid.evaluate((root, ci) => {
      const cells = [...root.querySelectorAll<HTMLElement>(`.gn-body .gn-cell[data-c="${ci}"]`)];
      const cut = cells.find((c) => {
        const content = c.querySelector<HTMLElement>('.gn-cell-content') ?? c;
        return content.scrollWidth > content.clientWidth;
      });
      return cut ? Number(cut.parentElement!.dataset.r) : -1;
    }, ci);
    expect(row, 'a Customer cell is cut off').toBeGreaterThanOrEqual(0);
    const c = cell(grid, row, ci);
    await c.hover();
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText((await c.textContent())!.trim());

    const amount = cell(grid, 1, await colIndex(grid, 'Amount'));
    await amount.hover();
    await expect(tip).toHaveText(/^\d+ × [\d.]+$/);
    const tb = await box(tip);
    const ab = await box(amount);
    // next to the cell it belongs to
    expect(Math.abs(tb.y - (ab.y + ab.height))).toBeLessThan(ab.height * 2);
  });
});

test.describe('right to left', () => {
  test('columns run from the right and pinned columns stay put', async ({ page }) => {
    // the Direction toolbar sets dir="rtl" on the story root, as an Arabic or Hebrew page would,
    // and rtl: true on the grid
    await page.setViewportSize({ width: 900, height: 720 });
    const grid = await openStory(
      page,
      'grid--playground',
      { pinnedColumns: true },
      { gridDir: 'rtl' },
    );
    const scroller = await box(grid.locator('.gn-scroller'));
    const order = header(grid, 'Order'); // pinned left: the right edge in rtl
    const customer = header(grid, 'Customer');
    const o0 = await box(order);
    const c0 = await box(customer);
    expect(o0.x).toBeGreaterThan(scroller.x + scroller.width / 2);
    expect(c0.x + c0.width).toBeCloseTo(o0.x, 0);
    const rownum = await box(grid.locator('.gn-header .gn-header-leaf').first());
    expect(rownum.x + rownum.width).toBeCloseTo(scroller.x + scroller.width, 0);

    await scrollGrid(grid, { left: 100 });
    expect((await box(order)).x).toBeCloseTo(o0.x, 0);
    expect((await box(customer)).x).toBeCloseTo(c0.x + 100, 0);

    // a click lands on the cell under the mouse; dragging an edge to the left widens
    const ci = await colIndex(grid, 'Region');
    await cell(grid, 1, ci).click();
    await expect(cell(grid, 1, ci)).toHaveClass(/gn-cell-focus/);
    const region = header(grid, 'Region');
    const w0 = (await box(region)).width;
    const hb = await box(region.locator('.gn-resize'));
    // its edge is on the left, and the handle lies inside the cell (Firefox gives the mouse on
    // the mirrored edge pixel itself to the header pane)
    expect(hb.x).toBeGreaterThanOrEqual((await box(region)).x);
    expect(hb.x).toBeLessThan((await box(region)).x + 10);
    await drag(page, center(hb), { x: center(hb).x - 60, y: center(hb).y });
    expect((await box(region)).width).toBeCloseTo(w0 + 60, 0);
  });
});

test.describe('keyboard', () => {
  test('arrow keys move the focus and keep it in view', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const ci = await colIndex(grid, 'Customer');
    await cell(grid, 0, ci).click();
    await expect(cell(grid, 0, ci)).toHaveClass(/gn-cell-focus/);
    await page.keyboard.press('ArrowDown');
    await expect(cell(grid, 1, ci)).toHaveClass(/gn-cell-focus/);
    await page.keyboard.press('ArrowRight');
    await expect(cell(grid, 1, ci + 1)).toHaveClass(/gn-cell-focus/);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(cell(grid, 0, ci)).toHaveClass(/gn-cell-focus/);
    for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowDown');
    const focused = cell(grid, 30, ci);
    await expect(focused).toHaveClass(/gn-cell-focus/);
    const fb = await box(focused);
    const gb = await box(grid);
    expect(fb.y + fb.height).toBeLessThanOrEqual(gb.y + gb.height);
    expect(fb.y).toBeGreaterThan(gb.y);
    await expect(grid.locator('.gn-cell-focus')).toHaveCount(1);
  });
});
