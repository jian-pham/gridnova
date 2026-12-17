import { expect, test } from '@playwright/test';

// The page (apps/e2e/csp) is served with style-src 'self' and script-src 'self', no
// 'unsafe-inline' (see serve.mjs). It drives the grid through the features that draw: grouping,
// sticky rows, menus, the filter popup, editors, charts, the find bar, the side panel, notes,
// formats, the loading overlay, the pivot, the filter builder and the row form. Every one must
// run without the browser refusing a style or a script.
test('the grid runs under a strict Content Security Policy', async ({ page }) => {
  const refused: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') refused.push(m.text());
  });
  page.on('pageerror', (e) => refused.push(`pageerror: ${e.message}`));
  await page.goto('/__csp/index.html');
  await page.waitForFunction(() => (window as unknown as { cspDone?: boolean }).cspDone, null, {
    timeout: 20_000,
  });
  const { steps, violations } = await page.evaluate(() => {
    const w = window as unknown as { cspSteps: string[]; cspViolations: string[] };
    return { steps: w.cspSteps, violations: w.cspViolations };
  });
  expect(steps.filter((s) => s.includes('FAILED'))).toEqual([]);
  expect(steps.length).toBeGreaterThan(30);
  expect(violations).toEqual([]);
  expect(refused).toEqual([]);
  // the styles set through the CSSOM still apply: cells are placed and sized
  const cell = page.locator('#grid .gn-body .gn-cell').first();
  const b = await cell.boundingBox();
  expect(b && b.width > 0 && b.height > 0).toBe(true);
  // chart colors are set through the CSSOM too (they were a style attribute, refused here)
  const fill = await page
    .locator('#chart .gn-chart-mark')
    .first()
    .evaluate((e) => getComputedStyle(e).fill);
  expect(fill).not.toBe('rgb(0, 0, 0)');
});
