// The <script> build (dist/gridnova-element.global.js): gridnova, the element and the CSS in one
// file. Loading it registers <gridnova-grid> and adds the grid's styles to the page.
import css from 'gridnova/style.css';
import { define } from './index';

export * from './index';

/** Adds the grid's CSS once, first in <head> so the page's own rules win. */
export function injectStyles(doc: Document | undefined = globalThis.document): void {
  // a page that links gridnova.css itself marks it with data-gridnova to skip this
  if (!doc?.head || doc.querySelector('[data-gridnova]')) return;
  const style = doc.createElement('style');
  style.setAttribute('data-gridnova', '');
  style.textContent = css;
  doc.head.prepend(style);
}

injectStyles();
define();
