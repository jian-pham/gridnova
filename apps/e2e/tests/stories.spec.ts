import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { type IndexEntry, watchErrors } from './support';

// the story list of the static build the tests run against
const indexFile = fileURLToPath(
  new URL('../../storybook/storybook-static/index.json', import.meta.url),
);
if (!existsSync(indexFile)) {
  throw new Error(`${indexFile} is missing: run pnpm build-storybook first (pnpm e2e does)`);
}
const entries = Object.values(
  (JSON.parse(readFileSync(indexFile, 'utf8')) as { entries: Record<string, IndexEntry> }).entries,
);
const stories = entries.filter((e) => e.type === 'story');

test('the build has stories', () => {
  expect(stories.length).toBeGreaterThanOrEqual(12);
});

for (const story of stories) {
  test(`${story.title} / ${story.name} renders a grid`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`/iframe.html?id=${story.id}&viewMode=story`);
    const roots = page.locator('.gn-root');
    await expect(roots.first()).toBeVisible();
    await expect(page.locator('.gn-root .gn-cell').first()).toBeVisible();
    // a grid of real size: jsdom passed grids of height 0
    const sizes = await roots.evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { width: r.width, height: r.height };
      }),
    );
    expect(
      sizes.some((s) => s.width > 200 && s.height > 50),
      `a grid larger than 200x50, got ${JSON.stringify(sizes)}`,
    ).toBe(true);
    // let timers, observers and async loads of the story run
    await page.waitForTimeout(300);
    expect(errors).toEqual([]);
  });
}
