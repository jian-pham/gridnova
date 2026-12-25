// The <script> build (dist/gridnova-element.global.js): gridnova, gridnova-charts, the elements and the
// CSS in one file. Loading it registers <gridnova-grid> and <gridnova-chart> and adds the grid's styles to
// the page.
import { registerModules } from 'gridnova';
import css from 'gridnova/style.css';
import chartsCss from 'gridnova-charts/style.css';
import { chartsModule, defineChart } from './chart';
import { define } from './index';

export * from './index';
export * from './chart';

/**
 * Adds the grid's CSS once, first in <head> so the page's own rules win. Under a Content
 * Security Policy without 'unsafe-inline' the <style> needs the nonce: the one of the <script>
 * that loaded this file is used. Or link gridnova.css with `data-gridnova` and nothing is added.
 */
export function injectStyles(
  doc: Document | undefined = globalThis.document,
  nonce: string | undefined = scriptNonce(doc),
): void {
  // a page that links gridnova.css itself marks it with data-gridnova to skip this
  if (!doc?.head || doc.querySelector('[data-gridnova]')) return;
  const style = doc.createElement('style');
  style.setAttribute('data-gridnova', '');
  if (nonce) style.nonce = nonce;
  style.textContent = `${css}\n${chartsCss}`;
  doc.head.prepend(style);
}

/** The nonce of the <script> running now (read while this file first runs). */
function scriptNonce(doc: Document | undefined): string | undefined {
  const script = doc?.currentScript as HTMLScriptElement | null | undefined;
  return script?.nonce || script?.getAttribute('nonce') || undefined;
}

injectStyles();
registerModules(chartsModule);
define();
defineChart();
