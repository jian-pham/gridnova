// A static file server for the Storybook build, with no dependencies. Playwright starts it
// (see playwright.config.ts): node serve.mjs <dir> <port>
//
// More folders are served for the strict-CSP page (tests/csp.spec.ts): /__core/, /__charts/ and
// /__element/ are the builds of those packages (packages/*/dist), /__csp/ the page itself, sent with a
// Content-Security-Policy that has no 'unsafe-inline'.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? '.');
const port = Number(process.argv[3] ?? 6107);
const here = fileURLToPath(new URL('.', import.meta.url));
const mounts = {
  '/__core/': resolve(here, '../../packages/core/dist'),
  '/__charts/': resolve(here, '../../packages/charts/dist'),
  '/__element/': resolve(here, '../../packages/element/dist'),
  '/__csp/': resolve(here, 'csp'),
  '/__bench/': resolve(here, 'bench/page'),
};
export const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json; charset=utf-8',
};

createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  let base = root;
  const mount = Object.keys(mounts).find((m) => path.startsWith(m));
  if (mount) {
    base = mounts[mount];
    path = path.slice(mount.length - 1);
  }
  let file = normalize(join(base, path));
  if (file !== base && !file.startsWith(base + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    statSync(file);
  } catch {
    res.writeHead(404).end('not found');
    return;
  }
  const headers = { 'content-type': types[extname(file)] ?? 'application/octet-stream' };
  if (mount === '/__csp/') headers['content-security-policy'] = STRICT_CSP;
  res.writeHead(200, headers);
  createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () =>
  process.stdout.write(`serving ${root} on http://127.0.0.1:${port}\n`),
);
