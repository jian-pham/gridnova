import { writeFileSync } from 'node:fs';
import { test, type Page, type TestInfo } from '@playwright/test';

// Frame times while the grid scrolls, one step per frame, in each browser of bench.config.ts.
// The page (bench/page) builds the rows and the grid; this drives it. In Chromium it also reads
// the browser's own counters of script, style and layout time (DevTools protocol, which
// Firefox and WebKit do not offer: there those columns are empty). ROWS and COLS set the size (default 1,000,000 × 6).

const ROWS = Number(process.env.ROWS ?? 1_000_000);
const FRAMES = Number(process.env.FRAMES ?? 300);

interface Result {
  case: string;
  frames: number;
  'median ms': number;
  'p95 ms': number;
  'max ms': number;
  'dropped (> 25 ms)': number;
  'blank frames': number;
  'script ms/frame': number | null;
  'layout+style ms/frame': number | null;
}

const results: Result[] = [];
const setup: Record<string, number> = {};

let browser = '';

async function run(page: Page, name: string, kind: string): Promise<void> {
  const cdp = browser === 'chromium' ? await page.context().newCDPSession(page) : null;
  await cdp?.send('Performance.enable');
  const metric = async () => {
    if (!cdp) return { script: NaN, layout: NaN };
    const { metrics } = await cdp.send('Performance.getMetrics');
    const get = (n: string) => (metrics.find((m) => m.name === n)?.value ?? 0) * 1000;
    return {
      script: get('ScriptDuration'),
      layout: get('LayoutDuration') + get('RecalcStyleDuration'),
    };
  };
  // one short run first, so the code is warm
  await page.evaluate((k) => (window as any).bench.scroll(k, 30), kind);
  const before = await metric();
  const { gaps, misses } = await page.evaluate(([k, n]) => (window as any).bench.scroll(k, n), [
    kind,
    FRAMES,
  ] as const);
  const after = await metric();
  const sorted = [...gaps].sort((a: number, b: number) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const perFrame = (v: number) => (Number.isNaN(v) ? null : r1(v / gaps.length));
  results.push({
    case: name,
    frames: gaps.length,
    'median ms': r1(at(0.5)),
    'p95 ms': r1(at(0.95)),
    'max ms': r1(sorted[sorted.length - 1]),
    // a frame that took more than one and a half display frames (60 Hz): one was skipped
    'dropped (> 25 ms)': gaps.filter((g: number) => g > 25).length,
    'blank frames': misses,
    'script ms/frame': perFrame(after.script - before.script),
    'layout+style ms/frame': perFrame(after.layout - before.layout),
  });
}

test.beforeEach(({ browserName }) => {
  browser = browserName;
});

test('scroll frame times', async ({ page }) => {
  await page.goto(`/__bench/index.html?rows=${ROWS}`);
  await page.waitForFunction(() => (window as any).benchReady, null, { timeout: 240_000 });
  Object.assign(
    setup,
    await page.evaluate(() => ({
      rows: (window as any).bench.rows,
      'make rows ms': Math.round((window as any).bench.dataMs),
      'create grid ms': Math.round((window as any).bench.createMs),
    })),
  );
  await run(page, 'smooth (100 px a frame)', 'smooth');
  await run(page, 'fling (3,000 px a frame)', 'fling');
  await run(page, 'jump (random place each frame)', 'jump');
  await page.goto(`/__bench/index.html?rows=${ROWS}&cols=40`);
  await page.waitForFunction(() => (window as any).benchReady, null, { timeout: 240_000 });
  await run(page, 'sideways, 40 columns (120 px a frame)', 'sideways');
});

interface PushResult {
  case: string;
  frames: number;
  'median frame ms': number;
  'p95 frame ms': number;
  'dropped (> 25 ms)': number;
  'median call ms': number;
  'p95 call ms': number;
  'rows built / push': number;
}

const pushes: PushResult[] = [];

// A server push of 20 prices in view each frame (applyTransaction), timed per call, with the
// rows built by each push counted: unsorted, sorted by a column the push does not write, and
// sorted by the pushed column (rows move, so the pipeline runs), and the same grouped by
// region with every group open (rows move within their groups, and the groups' totals).
test('push frame times', async ({ page }) => {
  await page.goto(`/__bench/index.html?rows=${ROWS}`);
  await page.waitForFunction(() => (window as any).benchReady, null, { timeout: 240_000 });
  const cases: Array<[string, string | null, boolean?]> = [
    ['push 20 prices, unsorted', null],
    ['push 20 prices, sorted by customer', 'customer'],
    ['push 20 prices, sorted by price', 'price'],
    ['push 20 prices, grouped by region, sorted by price', 'price', true],
  ];
  const n = Math.min(FRAMES, 120);
  for (const [name, sort, grouped = false] of cases) {
    await page.evaluate(([s, g]) => (window as any).bench.push(10, 20, s, g), [
      sort,
      grouped,
    ] as const);
    const { gaps, calls, built } = await page.evaluate(
      ([f, s, g]) => (window as any).bench.push(f, 20, s, g),
      [n, sort, grouped] as const,
    );
    const q = (list: number[], at: number) => {
      const sorted = [...list].sort((a, b) => a - b);
      return (
        Math.round(sorted[Math.min(sorted.length - 1, Math.floor(at * sorted.length))] * 10) / 10
      );
    };
    pushes.push({
      case: name,
      frames: gaps.length,
      'median frame ms': q(gaps, 0.5),
      'p95 frame ms': q(gaps, 0.95),
      'dropped (> 25 ms)': gaps.filter((g: number) => g > 25).length,
      'median call ms': q(calls, 0.5),
      'p95 call ms': q(calls, 0.95),
      'rows built / push': Math.round((built / gaps.length) * 10) / 10,
    });
  }
});

// eslint-disable-next-line no-empty-pattern -- Playwright wants the fixtures object destructured
test.afterAll(({}, info: TestInfo) => {
  console.log(`\n${info.project.name} setup: ${JSON.stringify(setup)}`);
  if (results.length) console.table(results);
  if (pushes.length) console.table(pushes);
  // one file per browser: BENCH_OUT=out.json writes out.chromium.json, out.firefox.json, ...
  const out = process.env.BENCH_OUT;
  if (out)
    writeFileSync(
      out.replace(/(\.json)?$/, `.${info.project.name}.json`),
      JSON.stringify({ browser: info.project.name, setup, results, pushes }, null, 2),
    );
});
