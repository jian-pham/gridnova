// Puts the docs site together in site/: the TypeDoc API reference (site/api, from `typedoc`),
// the Storybook (site/storybook, from `pnpm build-storybook`) and a landing page.
// The GitHub Pages workflow publishes the folder; locally: `pnpm site`, then serve site/.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const site = new URL('site/', root);
const storybook = new URL('apps/storybook/storybook-static/', root);
const api = new URL('site/api/index.html', root);

if (!existsSync(storybook))
  throw new Error('apps/storybook/storybook-static is missing: run pnpm build-storybook');
if (!existsSync(api)) throw new Error('site/api is missing: run typedoc');

mkdirSync(site, { recursive: true });
rmSync(new URL('storybook/', site), { recursive: true, force: true });
cpSync(storybook, new URL('storybook/', site), { recursive: true });

// the plain-HTML example of gridnova-element, with its one-file build next to it
const element = new URL('packages/element/', root);
const globalJs = new URL('dist/gridnova-element.global.js', element);
if (existsSync(globalJs)) {
  const examples = new URL('examples/', site);
  mkdirSync(new URL('dist/', examples), { recursive: true });
  cpSync(globalJs, new URL('dist/gridnova-element.global.js', examples));
  mkdirSync(new URL('element/', examples), { recursive: true });
  // the page loads ../dist/…, as in the repository
  writeFileSync(
    new URL('element/cdn.html', examples),
    readFileSync(new URL('examples/cdn.html', element), 'utf8'),
  );
}

const version = JSON.parse(
  readFileSync(new URL('packages/core/package.json', root), 'utf8'),
).version;
writeFileSync(
  new URL('index.html', site),
  `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>gridnova ${version}</title>
    <style>
      body { max-width: 720px; margin: 64px auto; padding: 0 24px; font: 16px/1.6 system-ui, sans-serif; color: #1f2937; }
      h1 { margin-bottom: 0; }
      p.lead { color: #6b7280; margin-top: 4px; }
      ul { padding: 0; list-style: none; }
      li { margin: 12px 0; padding: 16px 20px; border: 1px solid #e5e7eb; border-radius: 10px; }
      a { color: #4f46e5; font-weight: 600; text-decoration: none; }
      a:hover { text-decoration: underline; }
      code { background: #f3f4f6; padding: 2px 6px; border-radius: 4px; }
    </style>
  </head>
  <body>
    <h1>gridnova</h1>
    <p class="lead">Free, framework-agnostic data grid. Version ${version}.</p>
    <ul>
      <li><a href="api/">Guide and API reference</a><br />Every option, method and event (docs/API.md), and the types of the <code>gridnova</code> package.</li>
      <li><a href="storybook/">Storybook</a><br />A live story for each feature, with controls.</li>
      <li><a href="examples/element/cdn.html">Plain HTML page</a><br />&lt;gridnova-grid&gt; from one script tag, no bundler.</li>
      <li><a href="https://github.com/jian-pham/gridnova">Source on GitHub</a></li>
    </ul>
    <p><code>npm install gridnova</code></p>
  </body>
</html>
`,
);
console.log(`site/ ready: api, storybook${existsSync(globalJs) ? ', examples' : ''}, index.html`);
