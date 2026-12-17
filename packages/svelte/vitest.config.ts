import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  test: {
    projects: [
      {
        extends: true,
        // the client build of Svelte: `mount` is not available in the server build
        resolve: { conditions: ['browser'] },
        // runes ($state) in a test need a .svelte.ts file
        test: { name: 'client', environment: 'jsdom', include: ['test/**/*.test.svelte.ts'] },
      },
      {
        extends: true,
        // the server build: components compile for `render` from svelte/server
        test: { name: 'server', environment: 'node', include: ['test/**/*.ssr.test.ts'] },
      },
    ],
  },
});
