import { chromium } from '@playwright/test';
const idx = await (await fetch('http://localhost:6006/index.json')).json();
const docs = Object.values(idx.entries).filter((e) => e.type === 'docs');
const browser = await chromium.launch();
const problems = [];
async function check(page, d) {
  const errs = [];
  const onErr = (e) => errs.push(e.message);
  const onCon = (m) => m.type() === 'error' && errs.push(m.text().slice(0, 200));
  page.on('pageerror', onErr); page.on('console', onCon);
  await page.goto(`http://localhost:6006/iframe.html?id=${d.id}&viewMode=docs`);
  await page.waitForSelector('#storybook-docs h1', { timeout: 15000 }).catch(() => errs.push('no h1'));
  await page.waitForTimeout(800);
  const s = await page.evaluate(() => ({
    stories: document.querySelectorAll('#storybook-docs .docs-story').length,
    grids: document.querySelectorAll('#storybook-docs .gn-root').length,
  }));
  page.off('pageerror', onErr); page.off('console', onCon);
  if (errs.length || (s.stories && !s.grids)) problems.push({ id: d.id, ...s, errs: errs.slice(0, 3) });
}
const queue = [...docs];
await Promise.all(Array.from({ length: 4 }, async () => {
  const page = await browser.newPage();
  while (queue.length) await check(page, queue.shift());
}));
console.log('checked', docs.length, 'problems', problems.length);
console.log(JSON.stringify(problems, null, 1));
await browser.close();
