// Side-effect entry: `import 'gridnova-element/define'` registers <gridnova-grid>.
import { define, type GridNovaElement } from './index';

define();

declare global {
  interface HTMLElementTagNameMap {
    'gridnova-grid': GridNovaElement;
  }
}
