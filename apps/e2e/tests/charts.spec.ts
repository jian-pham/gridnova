import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Download, type Page } from '@playwright/test';
import { openStory, watchErrors } from './support';

// Chart export and cross-filtering need a real canvas and real clicks on SVG marks, which
// jsdom does not have.

const STORY = 'spreadsheet--charts';

async function bytesOf(download: Download): Promise<Buffer> {
  return readFileSync((await download.path())!);
}

async function downloadFrom(page: Page, click: () => Promise<void>): Promise<Buffer> {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  return bytesOf(download);
}

test('downloads the chart as PNG and SVG', async ({ page }) => {
  const errors = watchErrors(page);
  await openStory(page, STORY, { type: 'bar', crossFilter: false });
  const chart = page.locator('.gn-chart').first();
  await chart.locator('.gn-chart-download-btn').click();
  const png = await downloadFrom(page, () =>
    chart.locator('.gn-chart-download-item').first().click(),
  );
  expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  // 2× the chart's size on screen
  const shown = await chart.locator('svg.gn-chart-svg').boundingBox();
  expect(png.readUInt32BE(16)).toBe(Math.round(shown!.width * 2));
  await chart.locator('.gn-chart-download-btn').click();
  const svg = (
    await downloadFrom(page, () => chart.locator('.gn-chart-download-item').nth(1).click())
  ).toString('utf8');
  expect(svg).toMatch(/^<svg[^>]+xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  // the theme's colors are written in: no CSS variables are left
  expect(svg).not.toContain('var(');
  expect(svg).toMatch(/<rect[^>]+fill="rgb\(37, 125, 224\)"/);
  expect(errors).toEqual([]);
});

test('puts the chart into the Excel file and the PDF', async ({ page }) => {
  await openStory(page, STORY, { type: 'bar' });
  const xlsx = await downloadFrom(page, () =>
    page.getByRole('button', { name: 'Excel with the chart' }).click(),
  );
  expect(xlsx.includes(Buffer.from('xl/media/image1.png'))).toBe(true);
  expect(xlsx.includes(Buffer.from('xl/drawings/drawing1.xml'))).toBe(true);
  const pdf = await downloadFrom(page, () =>
    page.getByRole('button', { name: 'PDF with the chart' }).click(),
  );
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.includes(Buffer.from('/Subtype /Image'))).toBe(true);
});

test('filters the grid by the bar clicked, and clears it on a second click', async ({ page }) => {
  const grid = await openStory(page, STORY, { type: 'bar', crossFilter: true, secondAxis: false });
  const chart = page.locator('.gn-chart').first();
  const rows = grid.locator('.gn-body .gn-row');
  const before = await rows.count();
  const bar = chart.locator('rect.gn-chart-mark[data-i="2"]').first();
  await bar.click();
  await expect(rows).toHaveCount(1);
  await expect(chart.locator('.gn-chart-dim').first()).toBeVisible();
  await expect(bar).not.toHaveClass(/gn-chart-dim/);
  await bar.click();
  await expect(rows).toHaveCount(before);
  await expect(chart.locator('.gn-chart-dim')).toHaveCount(0);
});

test('edits the format in the panel, and the panel passes axe', async ({ page, browserName }) => {
  await openStory(page, STORY, { type: 'bar', secondAxis: false });
  const chart = page.locator('.gn-chart').first();
  await chart.locator('.gn-chart-format-btn').click();
  const side = chart.locator('.gn-chart-side');
  await expect(side).toBeVisible();
  await side.locator('.gn-chart-side-legend').selectOption('bottom');
  await side.locator('.gn-chart-side-yTitle').fill('Units');
  await side.locator('.gn-chart-side-labels').check();
  await expect(chart.locator('.gn-chart-axis-title')).toHaveText(['Units']);
  await expect(chart.locator('.gn-chart-label').first()).toBeVisible();
  const legendY = Number(await chart.locator('.gn-chart-legend-text').first().getAttribute('y'));
  const svgH = Number(await chart.locator('svg.gn-chart-svg').getAttribute('height'));
  expect(legendY).toBeGreaterThan(svgH - 30);
  if (browserName === 'chromium') {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('.gn-chart')
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual(
      [],
    );
  }
});
