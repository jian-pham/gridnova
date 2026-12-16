import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/define.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  // define.js reuses the class from index.js instead of bundling a second copy
  splitting: true,
  target: 'es2020',
  external: ['gridnova'],
});
