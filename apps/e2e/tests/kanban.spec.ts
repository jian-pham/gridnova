import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { box, watchErrors } from './support';

// The Kanban board (createKanban) in a real browser: layout the unit tests cannot see (lanes
// side by side, sticky headers), a real pointer drag with hit testing, the keyboard, and axe.

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Opens a Kanban story alone and waits for its first card. */
async function openBoard(
  page: Page,
  name: string,
  globals: Record<string, string> = {},
): Promise<Locator> {
  const g = Object.entries(globals)
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
  await page.goto(
    `/iframe.html?id=kanban-board--${name}&viewMode=story${g ? `&globals=${g}` : ''}`,
  );
  const board = page.locator('.gn-kanban').first();
  await expect(board.locator('.gn-kanban-card').first()).toBeVisible();
  return board;
}

const cell = (board: Locator, lane: string) =>
  board.locator(`.gn-kanban-cell[data-lane="${lane}"]`).first();
const titles = (l: Locator) => l.locator('.gn-kanban-card-title').allTextContents();

test.describe('kanban', () => {
  test('lanes sit side by side under their headers', async ({ page }) => {
    const board = await openBoard(page, 'basic');
    const heads = board.locator('.gn-kanban-head');
    await expect(heads).toHaveCount(4);
    const a = await box(heads.nth(0));
    const b = await box(heads.nth(1));
    expect(b.x).toBeGreaterThan(a.x + a.width - 1);
    const todo = await box(cell(board, 'todo'));
    expect(Math.abs(todo.x - a.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(todo.width - a.width)).toBeLessThanOrEqual(1);
  });

  test('a card dragged to another lane lands before the card under the pointer', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const board = await openBoard(page, 'basic');
    const card = board.locator('.gn-kanban-card', { hasText: 'Shipment list screen' });
    const target = cell(board, 'review').locator('.gn-kanban-card').first();
    const from = await box(card);
    const to = await box(target);
    await page.mouse.move(from.x + 20, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(to.x + 20, to.y + 5, { steps: 12 });
    await expect(board.locator('.gn-kanban-placeholder')).toBeVisible();
    await expect(board.locator('.gn-kanban-ghost')).toBeVisible();
    await page.mouse.up();
    await expect(board.locator('.gn-kanban-ghost')).toHaveCount(0);
    expect((await titles(cell(board, 'review')))[0]).toBe('Shipment list screen');
    await expect(board.locator('.gn-live')).toContainText('Dropped Shipment list screen');
    expect(errors).toEqual([]);
  });

  test('the keyboard picks a card up, moves it and drops it', async ({ page }) => {
    const board = await openBoard(page, 'basic');
    const first = board.locator('.gn-kanban-card').first();
    await first.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    expect(await titles(cell(board, 'doing'))).toContain('Shipment list screen');
    await expect(
      board.locator('.gn-kanban-card', { hasText: 'Shipment list screen' }),
    ).toBeFocused();
  });

  for (const theme of ['', 'gn-theme-dark']) {
    test(`has no axe violations${theme ? ' in the dark theme' : ''}`, async ({ page }) => {
      await openBoard(page, 'swimlanes', theme ? { gridTheme: theme } : {});
      const { violations } = await new AxeBuilder({ page })
        .withTags(TAGS)
        .include('.gn-kanban')
        .analyze();
      expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    });
  }

  test('over a limit, with custom cards and the filter, has no axe violations', async ({
    page,
  }) => {
    for (const name of ['limits', 'custom-cards', 'filter']) {
      await openBoard(page, name);
      const { violations } = await new AxeBuilder({ page })
        .withTags(TAGS)
        .include('.gn-kanban')
        .analyze();
      expect(violations.map((v) => `${name} ${v.id}: ${v.help}`)).toEqual([]);
    }
  });

  test('right to left puts the first lane on the right', async ({ page }) => {
    const board = await openBoard(page, 'basic', { gridDir: 'rtl' });
    const heads = board.locator('.gn-kanban-head');
    const a = await box(heads.nth(0));
    const b = await box(heads.nth(1));
    expect(a.x).toBeGreaterThan(b.x);
  });
});
