import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// Strips TypeScript from the .svelte files that svelte-package ships.
export default { preprocess: vitePreprocess({ script: true }) };
