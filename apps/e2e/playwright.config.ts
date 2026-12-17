import { defineConfig, devices } from '@playwright/test';

/** Port of the static server; not Storybook's 6006 nor Vite's 5173, so a dev server can run. */
const PORT = Number(process.env.E2E_PORT ?? 6107);
const CI = !!process.env.CI;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  // E2E_BROWSERS=chromium (or a comma list) runs fewer; CI runs them all
  projects: [
    {
      name: 'chromium',
      testIgnore: /touch\.spec/,
      use: {
        ...devices['Desktop Chrome'],
        // real scrollbars, as on a desktop: they take width the grid has to fit around
        launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
      },
    },
    {
      name: 'firefox',
      testIgnore: /touch\.spec/,
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      testIgnore: /touch\.spec/,
      use: { ...devices['Desktop Safari'] },
    },
    {
      // a phone: touch events from the DevTools protocol, so Chromium only
      name: 'touch',
      testMatch: /touch\.spec/,
      use: { ...devices['Pixel 7'] },
    },
  ].filter(
    (p) => !process.env.E2E_BROWSERS || process.env.E2E_BROWSERS.split(',').includes(p.name),
  ),
  // the static Storybook build (pnpm build-storybook), served as is
  webServer: {
    command: `node serve.mjs ../storybook/storybook-static ${PORT}`,
    url: `http://127.0.0.1:${PORT}/index.json`,
    reuseExistingServer: !CI,
    timeout: 30_000,
  },
});
