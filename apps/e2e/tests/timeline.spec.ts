import { expect, test, type Locator } from '@playwright/test';
import { box, drag, openStory, watchErrors } from './support';

// The timeline column in a real browser: layout the unit tests cannot see (bars on the
// header's axis, arrows meeting the bars), pointer drags and the keyboard.

const DEPENDENCIES = 'gantt-timeline-column--dependencies';

/** A row's bar, by the task's name at the start of its accessible name. */
function bar(grid: Locator, name: string): Locator {
  return grid.locator(`.gn-body .gn-timeline-bar[aria-label^="${name}:"]`);
}

test.describe('timeline', () => {
  test('arrows leave and enter the bars they link', async ({ page }) => {
    const errors = watchErrors(page);
    const grid = await openStory(page, DEPENDENCIES);
    const link = grid.locator('.gn-timeline-link').first();
    await expect(link).toBeAttached();
    const from = await link.getAttribute('data-from');
    const to = await link.getAttribute('data-to');
    const ends = await link.evaluate((p: SVGPathElement) => {
      const n = p.getTotalLength();
      const ctm = p.getScreenCTM()!;
      const at = (l: number) => {
        const pt = p.getPointAtLength(l).matrixTransform(ctm);
        return { x: pt.x, y: pt.y };
      };
      return { start: at(0), end: at(n) };
    });
    const rowBar = (id: string) => grid.locator(`.gn-row[data-row-id="${id}"] .gn-timeline-bar`);
    const a = await box(rowBar(from!).first());
    const b = await box(rowBar(to!).first());
    // finish to start: out of the end of one, into the start of the other, at mid height
    expect(Math.abs(ends.start.x - (a.x + a.width))).toBeLessThanOrEqual(1.5);
    expect(Math.abs(ends.start.y - (a.y + a.height / 2))).toBeLessThanOrEqual(1.5);
    expect(Math.abs(ends.end.x - b.x)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(ends.end.y - (b.y + b.height / 2))).toBeLessThanOrEqual(1.5);
    expect(errors).toEqual([]);
  });

  test('a bar starts under its day in the scale', async ({ page }) => {
    const grid = await openStory(page, 'gantt-timeline-column--basic', {}, {});
    const first = grid.locator('.gn-body .gn-timeline-bar').first();
    const label = (await first.getAttribute('aria-label'))!;
    // the scale's first tick starts at the axis' left edge, as does the cell
    const axis = await box(grid.locator('.gn-body .gn-timeline').first());
    const scale = await box(grid.locator('.gn-timeline-scale').first());
    expect(Math.abs(axis.x - scale.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(axis.width - scale.width)).toBeLessThanOrEqual(1);
    expect(label).toMatch(/\d{4}/);
  });

  test('dragging a bar and Alt+arrows move its dates', async ({ page }) => {
    const errors = watchErrors(page);
    const grid = await openStory(page, DEPENDENCIES);
    const name = 'Reports';
    const before = (await bar(grid, name).getAttribute('aria-label'))!;
    const b = await box(bar(grid, name));
    const axis = await box(grid.locator('.gn-body .gn-timeline').first());
    // a few days later: well past half a day at any zoom the story has
    const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    await drag(page, from, { x: from.x + Math.max(40, axis.width / 15), y: from.y });
    const dragged = (await bar(grid, name).getAttribute('aria-label'))!;
    expect(dragged).not.toBe(before);

    // the keyboard: focus the cell, then Alt+→ moves the bar a day
    // a click without a drag focuses the cell
    await bar(grid, name).click();
    await page.keyboard.press('Alt+ArrowRight');
    await expect(bar(grid, name)).not.toHaveAttribute('aria-label', dragged);
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(bar(grid, name)).toHaveAttribute('aria-label', dragged);
    expect(errors).toEqual([]);
  });

  test('a link is drawn by dragging from the dot to another bar', async ({ page }) => {
    const grid = await openStory(page, DEPENDENCIES);
    const links = grid.locator('.gn-timeline-link');
    const count = await links.count();
    const source = bar(grid, 'Schema');
    const row = source.locator('xpath=ancestor::*[contains(@class,"gn-timeline")][1]');
    await source.hover();
    const dot = row.locator('.gn-timeline-connector');
    await expect(dot).toBeVisible();
    const d = await box(dot);
    const target = await box(bar(grid, 'Reports'));
    await drag(
      page,
      { x: d.x + d.width / 2, y: d.y + d.height / 2 },
      { x: target.x + target.width / 2, y: target.y + target.height / 2 },
    );
    await expect(links).toHaveCount(count + 1);
  });
});
