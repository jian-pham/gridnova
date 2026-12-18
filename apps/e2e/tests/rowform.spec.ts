import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openStory } from './support';

// The row form (items 109 and 110): `editType: 'form'` in Editing › Editing, its layout
// controls, the keyboard, a server check, stacking on a narrow screen, and axe over the open
// form in every browser.

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function audit(page: Page, selector: string): Promise<string[]> {
  // the dialog pops in: contrast is checked once the animation is over
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).include(selector).analyze();
  return violations.map((v) => `${v.id} (${v.impact}): ${v.help}`);
}

const FORM_ARGS = {
  editType: 'form',
  formColumns: 3,
  formGroups: true,
  formOnlyField: true,
  asyncCheck: true,
  latency: 400,
};

test.describe('row form', () => {
  test('opens on a double click with groups and three fields per line; axe finds nothing', async ({
    page,
    browserName,
  }) => {
    test.slow(browserName !== 'chromium');
    await page.setViewportSize({ width: 1280, height: 900 });
    const grid = await openStory(page, 'editing--editing', FORM_ARGS);
    await grid.locator('.gn-body .gn-row[data-r="1"] .gn-cell[data-col-id="qty"]').dblclick();
    const form = page.locator('dialog.gn-row-form');
    await expect(form).toBeVisible();
    // the keyboard is in the field of the cell
    await expect(form.locator('[name="qty"]')).toBeFocused();
    await expect(form.locator('legend')).toHaveText(['Order', 'Shipping', 'Notes']);
    // the form-only field (hidden in the grid) is there
    await expect(form.locator('[name="internalNote"]')).toBeVisible();
    expect(await grid.locator('.gn-header-leaf[data-col-id="internalNote"]').count()).toBe(0);
    // three fields per line in the Order group
    const order = form.locator('fieldset').first().locator('.gn-field');
    const xs = await Promise.all(
      [0, 1, 2, 3].map(async (i) => (await order.nth(i).boundingBox())!.x),
    );
    expect(new Set(xs.slice(0, 3).map(Math.round)).size).toBe(3);
    expect(Math.round(xs[3])).toBe(Math.round(xs[0]));
    expect(await audit(page, 'dialog.gn-row-form')).toEqual([]);
  });

  test('keyboard: typing opens it with the key, Tab stays inside, Enter saves, undo', async ({
    page,
  }) => {
    const grid = await openStory(page, 'editing--editing', { editType: 'form' });
    const customer = grid.locator('.gn-body .gn-row[data-r="0"] .gn-cell[data-col-id="customer"]');
    const before = (await customer.textContent())!.trim();
    await customer.click();
    await page.keyboard.press('Z');
    const form = page.locator('dialog.gn-row-form');
    await expect(form).toBeVisible();
    const field = form.locator('[name="customer"]');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Z');
    await page.keyboard.type('ed');
    // Tab goes round the form and never leaves it
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(
        () => !!document.activeElement?.closest('dialog.gn-row-form'),
      );
      expect(inside).toBe(true);
    }
    await field.focus();
    await page.keyboard.press('Enter');
    await expect(form).toBeHidden();
    await expect(customer).toHaveText('Zed');
    // the grid has the keyboard again, and the save is one undo step
    await page.keyboard.press('Control+Z');
    await expect(customer).toHaveText(before);
  });

  test('Escape cancels and discards what was typed', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing', { editType: 'form' });
    const customer = grid.locator('.gn-body .gn-row[data-r="0"] .gn-cell[data-col-id="customer"]');
    const before = (await customer.textContent())!.trim();
    await customer.dblclick();
    const form = page.locator('dialog.gn-row-form');
    await page.keyboard.type('Nope');
    await page.keyboard.press('Escape');
    await expect(form).toBeHidden();
    await expect(customer).toHaveText(before);
  });

  test('waits for the server check, then shows its refusal on the field', async ({ page }) => {
    const grid = await openStory(page, 'editing--editing', FORM_ARGS);
    await grid.locator('.gn-body .gn-row[data-r="0"] .gn-cell[data-col-id="customer"]').dblclick();
    const form = page.locator('dialog.gn-row-form');
    const ref = form.locator('[name="ref"]');
    await ref.fill('X42');
    await form.locator('.gn-btn-primary').click();
    await expect(form.locator('[role="status"]')).toHaveText('Checking…');
    await expect(ref).toHaveAttribute('aria-invalid', 'true');
    await expect(
      form.locator('.gn-field-error').filter({ hasText: 'X42 is already used' }),
    ).toBeVisible();
    await expect(form).toBeVisible();
    await ref.fill('R42');
    await form.locator('.gn-btn-primary').click();
    await expect(form).toBeHidden();
  });

  test('a narrow screen stacks the fields in one column', async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    const grid = await openStory(page, 'editing--editing', FORM_ARGS);
    await grid.locator('.gn-body .gn-row[data-r="0"] .gn-cell[data-col-id="customer"]').dblclick();
    const form = page.locator('dialog.gn-row-form');
    await expect(form).toBeVisible();
    // the dialog pops in (a scale animation): measure once it has settled
    await form.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((x) => x.finished)),
    );
    const fields = form.locator('fieldset').first().locator('.gn-field');
    const a = (await fields.nth(0).boundingBox())!;
    const b = (await fields.nth(1).boundingBox())!;
    expect(Math.round(b.x)).toBe(Math.round(a.x));
    expect(b.y).toBeGreaterThan(a.y);
    expect((await form.boundingBox())!.width).toBeLessThanOrEqual(420);
  });
});
