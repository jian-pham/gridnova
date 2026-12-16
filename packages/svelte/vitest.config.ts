import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  // the client build of Svelte: `mount` is not available in the server build
  resolve: { conditions: ['browser'] },
  // runes ($state) in a test need a .svelte.ts file
  test: { environment: 'jsdom', include: ['test/**/*.test.svelte.ts'] },
});
