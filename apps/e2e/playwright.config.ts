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
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // real scrollbars, as on a desktop: they take width the grid has to fit around
        launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
      },
    },
  ],
  // the static Storybook build (pnpm build-storybook), served as is
  webServer: {
    command: `node serve.mjs ../storybook/storybook-static ${PORT}`,
    url: `http://127.0.0.1:${PORT}/index.json`,
    reuseExistingServer: !CI,
    timeout: 30_000,
  },
});
