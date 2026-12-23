import { expect, type Locator, type Page } from '@playwright/test';

/** An entry of storybook-static/index.json. */
export interface IndexEntry {
  id: string;
  title: string;
  name: string;
  type: 'story' | 'docs';
}

/** Problems the page reported while a test ran: uncaught errors and console.error calls. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}

/**
 * What a story shows: the selector of its root, and of the part that says it has drawn. Most
 * show a grid; the products that work without one have a root of their own.
 */
export function contentOf(story: Pick<IndexEntry, 'title'>): { root: string; ready: string } {
  if (story.title === 'Charts/Charts without a grid')
    return { root: '.gn-chart-standalone', ready: 'svg.gn-chart-svg' };
  if (story.title.startsWith('Event/'))
    return { root: '.gn-event-calendar', ready: '.gn-ec-event' };
  if (story.title.startsWith('Kanban/')) return { root: '.gn-kanban', ready: '.gn-kanban-card' };
  return { root: '.gn-root', ready: '.gn-cell' };
}

/** Opens any story alone and waits for its first grid, chart, calendar or board to have drawn. */
export async function openContent(
  page: Page,
  story: Pick<IndexEntry, 'id' | 'title'>,
  globals: Record<string, string> = {},
): Promise<Locator> {
  const { root, ready } = contentOf(story);
  const g = Object.entries(globals)
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
  await page.goto(`/iframe.html?id=${story.id}&viewMode=story${g ? `&globals=${g}` : ''}`);
  const content = page.locator(root).first();
  await expect(content.locator(ready).first()).toBeVisible();
  return content;
}

/**
 * Opens a story alone (no Storybook UI) and waits for its first grid to have cells. `args`
 * overrides the story's args, as Controls would; `globals` the toolbar's (gridTheme, gridLocale,
 * gridDir).
 */
export async function openStory(
  page: Page,
  id: string,
  args: Record<string, string | number | boolean> = {},
  globals: Record<string, string> = {},
): Promise<Locator> {
  const pairs = (o: Record<string, string | number | boolean>) =>
    Object.entries(o)
      .map(([k, v]) => `${k}:${v}`)
      .join(';');
  const a = pairs(args);
  const g = pairs(globals);
  await page.goto(
    `/iframe.html?id=${id}&viewMode=story${a ? `&args=${a}` : ''}${g ? `&globals=${g}` : ''}`,
  );
  const grid = page.locator('.gn-root').first();
  await expect(grid.locator('.gn-cell').first()).toBeVisible();
  return grid;
}

/** The bounding box of a locator, failing the test when it has none. */
export async function box(
  l: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await l.boundingBox();
  expect(b, 'element has a box').not.toBeNull();
  return b!;
}

/** A body cell by display row index and display column index. */
export function cell(grid: Locator, row: number, col: number): Locator {
  return grid.locator(`.gn-body .gn-row[data-r="${row}"] .gn-cell[data-c="${col}"]`);
}

/** The header cell of a column by its header text. */
export function header(grid: Locator, text: string): Locator {
  return grid
    .locator('.gn-header-cell[data-col-id]')
    .filter({ has: grid.page().locator('.gn-header-label', { hasText: new RegExp(`^${text}$`) }) });
}

/** Drags with the mouse from one point to another in small steps, as a person would. */
export async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 12,
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

/** The center of a box. */
export function center(b: { x: number; y: number; width: number; height: number }): {
  x: number;
  y: number;
} {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
