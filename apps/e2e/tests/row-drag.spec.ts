import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { box, openStory, watchErrors } from './support';

// Dragging rows by their handle (column.rowDrag) in a real browser: how the drop line is
// drawn on the screen's pixels, and how the marker behaves while the pointer moves, which
// the unit tests cannot see.

const FLAT = 'data-grid-rows-moving-rows--basic';
const TREE = 'data-grid-rows-moving-rows--tree';
/** --gn-accent of the default theme, the drop line's colour. */
const ACCENT = [0x4f, 0x46, 0xe5];

/**
 * A page at a display scale. Chromium gets the scale as Windows display scaling gives it
 * (--force-device-scale-factor): its emulated scale (deviceScaleFactor) resamples the
 * screenshot, so even a fixed element on whole pixels comes out with blurred edges there.
 */
async function pageAtScale(
  browser: Browser,
  launch: () => Promise<Browser>,
  dpr: number,
  baseURL: string | undefined,
): Promise<{ page: Page; close: () => Promise<void> }> {
  if (browser.browserType().name() === 'chromium' && dpr !== 1) {
    const own = await launch();
    const ctx = await own.newContext({
      viewport: null,
      deviceScaleFactor: undefined,
      isMobile: undefined,
      hasTouch: undefined,
      baseURL,
    });
    return { page: await ctx.newPage(), close: () => own.close() };
  }
  const ctx = await browser.newContext({
    deviceScaleFactor: dpr,
    viewport: { width: 1000, height: 800 },
    baseURL,
  });
  return { page: await ctx.newPage(), close: () => ctx.close() };
}

/**
 * The colours of a column of device pixels of the screen, from device row `from` on. The
 * whole viewport is captured, so no clip edge falls part way into a pixel; the page itself
 * decodes the image, so the test needs no image library.
 */
async function pixelColumn(page: Page, x: number, from: number, count: number) {
  const png = await page.screenshot({ scale: 'device' });
  return page.evaluate(
    async ([b64, x, from, count]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(x, from, 1, count).data;
      const out: number[][] = [];
      for (let i = 0; i < count; i++) out.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
      return out;
    },
    [png.toString('base64'), x, from, count] as [string, number, number, number],
  );
}

const isAccent = (p: number[]) => p.every((v, i) => Math.abs(v - ACCENT[i]) <= 6);
/** Accent mixed with the background: a line edge drawn part way into a pixel. */
const isBlend = (p: number[]) => !isAccent(p) && p[2] - p[0] > 24;

/** A row by the text in it. */
const row = (grid: Locator, text: string) =>
  grid.locator('.gn-body .gn-row', { hasText: text }).first();

/** Records the marker after each mousemove: what it shows and where, or that it went away. */
async function recordMarker(grid: Locator): Promise<void> {
  await grid.evaluate((g) => {
    const w = window as unknown as { markerLog: string[] };
    w.markerLog = [];
    let first: Element | null = null;
    window.addEventListener('mousemove', () => {
      const m = g.querySelector<HTMLElement>('.gn-row-drop');
      if (!m && !first) return; // not dragging yet
      first ??= m;
      if (!m || !m.isConnected || m !== first) w.markerLog.push('replaced');
      else if (m.hidden) w.markerLog.push('hidden');
      else {
        const shape = m.classList.contains('gn-row-drop-inside') ? 'box' : 'line';
        w.markerLog.push(`${shape} ${m.style.top} ${m.style.getPropertyValue('--gn-row-drop-at')}`);
      }
    });
  });
}

const markerLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { markerLog: string[] }).markerLog);

/** The log with repeats next to each other merged. */
const runs = (log: string[]) => log.filter((s, i) => s !== log[i - 1]);

test.describe('row drag', () => {
  for (const dpr of [1, 1.25, 1.5, 2]) {
    test(`the drop line is equally thick at every row border, scale ${dpr}`, async ({
      browser,
      playwright,
      baseURL,
    }) => {
      const launch = () =>
        playwright.chromium.launch({
          args: [`--force-device-scale-factor=${dpr}`, '--window-size=1000,800'],
        });
      const { page, close } = await pageAtScale(browser, launch, dpr, baseURL);
      expect(await page.evaluate(() => devicePixelRatio)).toBe(dpr);
      const grid = await openStory(page, FLAT);
      const handle = await box(grid.locator('.gn-body .gn-row[data-r="0"] .gn-row-drag'));
      await page.mouse.move(handle.x + 5, handle.y + 7);
      await page.mouse.down();
      const expected = Math.max(1, Math.round(1.5 * dpr));
      const line = grid.locator('.gn-row-drop');
      const thickness: number[] = [];
      for (let r = 1; r < 7; r++) {
        const cell = await box(grid.locator(`.gn-body .gn-row[data-r="${r}"] .gn-cell`).first());
        // the lower part of row r: the line goes on its bottom border
        await page.mouse.move(handle.x + 5, cell.y + cell.height * 0.8, { steps: 3 });
        await expect(line).toBeVisible();
        const rect = await line.evaluate((e) => {
          const b = e.getBoundingClientRect();
          return { top: b.top, height: b.height };
        });
        // on whole device pixels, centred on the border
        expect(Math.abs(rect.top * dpr - Math.round(rect.top * dpr))).toBeLessThan(0.05);
        expect(Math.round(rect.height * dpr)).toBe(expected);
        const border = cell.y + cell.height;
        expect(Math.abs(rect.top + rect.height / 2 - border)).toBeLessThanOrEqual(1);
        // and so drawn: that many pixels of the accent, no blurred edge
        const from = Math.round(rect.top * dpr) - 4;
        const pixels = await pixelColumn(page, Math.round((handle.x + 120) * dpr), from, 12);
        expect(pixels.filter(isBlend).length, `blurred pixels at row ${r}`).toBe(0);
        thickness.push(pixels.filter(isAccent).length);
      }
      expect(thickness).toEqual(thickness.map(() => expected));
      await page.mouse.up();
      await close();
    });
  }

  test('the tree marker moves through each place once, and stays on', async ({
    page,
    browserName,
  }) => {
    // a mouse move per pixel: 13 s alone in WebKit, over 30 s with every worker busy
    test.slow(browserName === 'webkit');
    const errors = watchErrors(page);
    const grid = await openStory(page, TREE);
    await recordMarker(grid);
    const handle = await box(row(grid, 'Web').locator('.gn-row-drag'));
    await page.mouse.move(handle.x + 5, handle.y + 7);
    await page.mouse.down();
    const first = await box(row(grid, 'Company'));
    const last = await box(row(grid, 'Finance'));
    // down from the first row to the last, a pixel at a time
    for (let y = first.y + 1; y < last.y + last.height - 1; y++)
      await page.mouse.move(handle.x + 40, y);
    const log = await markerLog(page);
    expect(log).not.toContain('replaced');
    const seen = runs(log);
    // a place shown once is not shown again further down: nothing comes and goes
    expect(new Set(seen).size, seen.join('\n')).toBe(seen.length);
    // it hides only over the dragged row itself, in one stretch
    expect(seen.filter((s) => s === 'hidden').length).toBe(1);
    await page.mouse.up();
    expect(errors).toEqual([]);
  });

  test('the line starts at the text of its level, and a row cannot go below itself', async ({
    page,
  }) => {
    const grid = await openStory(page, TREE);
    const body = await box(grid.locator('.gn-body'));
    const marker = grid.locator('.gn-row-drop');
    const label = page.locator('.gn-row-drag-action');
    const web = await box(row(grid, 'Web').locator('.gn-row-drag'));
    await page.mouse.move(web.x + 5, web.y + 7);
    await page.mouse.down();
    for (const [name, words] of [
      ['Finance', 'In Company, before Finance'],
      ['Sales', 'In Company, before Sales'],
    ]) {
      const r = await box(row(grid, name));
      await page.mouse.move(web.x + 40, r.y + 3, { steps: 3 });
      await expect(label).toHaveText(words);
      const line = await box(marker);
      const text = await box(row(grid, name).locator('.gn-cell-tree > .gn-cell-content'));
      expect(Math.abs(line.x - text.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(line.x + line.width - (body.x + body.width))).toBeLessThan(1);
    }
    await page.keyboard.press('Escape');
    await expect(label).toHaveCount(0);
    await page.mouse.up();
    // a parent over its own child
    const company = await box(row(grid, 'Company').locator('.gn-row-drag'));
    await page.mouse.move(company.x + 5, company.y + 7);
    await page.mouse.down();
    const sales = await box(row(grid, 'Sales'));
    await page.mouse.move(company.x + 40, sales.y + sales.height / 2, { steps: 3 });
    await expect(marker).toHaveClass(/gn-row-drop-blocked/);
    await expect(label).toHaveText('Cannot go inside itself');
    await page.mouse.up();
    await expect(row(grid, 'Company')).toHaveAttribute('aria-level', '1');
  });

  test('the focused cell is not outlined while a row is dragged', async ({ page }) => {
    const grid = await openStory(page, TREE);
    await row(grid, 'Sales').locator('.gn-cell').last().click();
    const focus = grid.locator('.gn-range-box:not([hidden])').first();
    await expect(focus).toBeVisible();
    const handle = await box(row(grid, 'Finance').locator('.gn-row-drag'));
    const web = await box(row(grid, 'Web'));
    await page.mouse.move(handle.x + 5, handle.y + 7);
    await page.mouse.down();
    await page.mouse.move(handle.x + 40, web.y + 3, { steps: 3 });
    await expect(grid.locator('.gn-row-drop')).toBeVisible();
    await expect(focus).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(focus).toBeVisible();
    await page.mouse.up();
  });

  test('a pointer trembling on a zone border keeps one marker', async ({ page }) => {
    const grid = await openStory(page, TREE);
    await recordMarker(grid);
    const handle = await box(row(grid, 'Finance').locator('.gn-row-drag'));
    await page.mouse.move(handle.x + 5, handle.y + 7);
    await page.mouse.down();
    // Sales: before it above a quarter of its height, into it below
    const sales = await box(row(grid, 'Sales'));
    const border = sales.y + sales.height * 0.25;
    await page.mouse.move(handle.x + 40, border - 3, { steps: 5 });
    await page.evaluate(() => {
      (window as unknown as { markerLog: string[] }).markerLog.length = 0;
    });
    for (let i = 0; i < 10; i++) await page.mouse.move(handle.x + 40, border + (i % 2 ? -1 : 1));
    const seen = runs(await markerLog(page));
    expect(seen, seen.join('\n')).toHaveLength(1);
    expect(seen[0]).toMatch(/^line /);
    // further in, the box takes over
    await page.mouse.move(handle.x + 40, sales.y + sales.height / 2, { steps: 3 });
    expect(runs(await markerLog(page)).at(-1)).toMatch(/^box /);
    // and the drop is the one shown: Finance (a child of Company) goes into Sales
    await page.mouse.up();
    await expect(row(grid, 'Finance')).toHaveAttribute('aria-level', '3');
  });
});
