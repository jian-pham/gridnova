import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';

mkdirSync('dist/themes', { recursive: true });
copyFileSync('src/styles/gridnova.css', 'dist/gridnova.css');
// the theme presets, each its own entry point (`gridnova/themes/<name>.css`)
for (const file of readdirSync('src/styles/themes')) {
  if (file.endsWith('.css')) copyFileSync(`src/styles/themes/${file}`, `dist/themes/${file}`);
}
