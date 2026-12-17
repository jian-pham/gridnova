import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { box, cell, center, header, openStory, watchErrors } from './support';

// Runs in the `touch` project only (a phone in Chromium, see playwright.config.ts): the fingers
// come from the DevTools protocol, which sends real touch and pointer events (pointerType
// 'touch') and scrolls the page natively, as a finger does.

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = watchErrors(page);
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

type Point = { x: number; y: number };

async function finger(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}

async function touch(
  cdp: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  at?: Point,
): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: at ? [{ x: Math.round(at.x), y: Math.round(at.y) }] : [],
  });
}

/** A finger rests on a point, then moves to another in small steps and lifts. */
async function longPressDrag(page: Page, from: Point, to: Point | null): Promise<void> {
  const cdp = await finger(page);
  await touch(cdp, 'touchStart', from);
  await page.waitForTimeout(650); // past the long press (450 ms)
  if (to) {
    for (let i = 1; i <= 10; i++) {
      await touch(cdp, 'touchMove', {
        x: from.x + ((to.x - from.x) * i) / 10,
        y: from.y + ((to.y - from.y) * i) / 10,
      });
    }
  }
  await touch(cdp, 'touchEnd');
}

/** Display column index of a header. */
async function colIndex(grid: Locator, text: string): Promise<number> {
  return Number(await header(grid, text).getAttribute('data-c'));
}

async function scrollTop(grid: Locator): Promise<number> {
  return grid.evaluate((root) => root.querySelector<HTMLElement>('.gn-scroller')!.scrollTop);
}

test.describe('touch', () => {
  test('a tap focuses a cell, a double tap edits it', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing');
    const target = cell(grid, 1, await colIndex(grid, 'Customer'));
    const at = center(await box(target));
    await page.touchscreen.tap(at.x, at.y);
    await expect(target).toHaveClass(/gn-cell-focus/);
    await page.waitForTimeout(400); // not a double tap with the first
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(at.x, at.y);
    await expect(grid.locator('.gn-editor')).toBeVisible();
  });

  test('a tap on a header sorts', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const head = header(grid, 'Customer');
    const at = center(await box(head.locator('.gn-header-label')));
    await page.touchscreen.tap(at.x, at.y);
    await expect(head).toHaveAttribute('aria-sort', 'ascending');
  });

  test('a swipe scrolls the rows', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground'); // 10,000 rows
    // the scroller's box (.gn-body is the whole content, far taller than the screen)
    const sb = await box(grid.locator('.gn-scroller'));
    const view = page.viewportSize()!;
    const x = Math.min(sb.x + sb.width / 2, view.width / 2);
    const from = Math.min(sb.y + sb.height, view.height) - 20;
    const to = Math.max(sb.y, 0) + 60;
    // a finger moving at once (no long press): the browser scrolls, the grid lets it
    const cdp = await finger(page);
    await touch(cdp, 'touchStart', { x, y: from });
    for (let i = 1; i <= 20; i++)
      await touch(cdp, 'touchMove', { x, y: from - ((from - to) * i) / 20 });
    await touch(cdp, 'touchEnd');
    await expect.poll(() => scrollTop(grid)).toBeGreaterThan(50);
    // the rows in view follow (virtualization), no blank body
    await expect(grid.locator('.gn-body .gn-row').first()).toBeVisible();
    const first = await grid
      .locator('.gn-body .gn-pane-center .gn-row')
      .evaluateAll((rows) => Math.min(...rows.map((r) => Number((r as HTMLElement).dataset.r))));
    expect(first).toBeGreaterThan(0);
  });

  test('a long press then a drag selects a range', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground');
    const c = await colIndex(grid, 'Customer');
    const from = center(await box(cell(grid, 1, c)));
    const to = center(await box(cell(grid, 4, c + 1)));
    await longPressDrag(page, from, to);
    await expect(grid.locator('.gn-body .gn-cell[aria-selected="true"]')).toHaveCount(8);
    // the page did not scroll while the grid owned the finger
    expect(await scrollTop(grid)).toBe(0);
  });

  test('a long press released in place opens the context menu', async ({ page }) => {
    const grid = await openStory(page, 'grid--playground', { cellMenu: 'app items' });
    const at = center(await box(cell(grid, 2, await colIndex(grid, 'Customer'))));
    await longPressDrag(page, at, null);
    await expect(page.locator('.gn-menu').first()).toBeVisible();
  });
});
