import { defineConfig, devices } from '@playwright/test';

/**
 * Scroll frame times in Chromium, Firefox and WebKit (pnpm --filter gridnova-e2e bench). Not a test run: one
 * worker, so the machine is not shared, and a long timeout for a million rows.
 */
const PORT = Number(process.env.E2E_PORT ?? 6108);

export default defineConfig({
  testDir: './bench',
  testMatch: /\.bench\.ts$/,
  workers: 1,
  timeout: 300_000,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  // BENCH_BROWSERS=chromium (or a comma list) runs fewer
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], viewport: { width: 1400, height: 900 } },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], viewport: { width: 1400, height: 900 } },
    },
  ].filter(
    (p) => !process.env.BENCH_BROWSERS || process.env.BENCH_BROWSERS.split(',').includes(p.name),
  ),
  webServer: {
    command: `node serve.mjs ../storybook/storybook-static ${PORT}`,
    url: `http://127.0.0.1:${PORT}/__bench/index.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
