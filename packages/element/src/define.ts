// Side-effect entry: `import 'gridnova-element/define'` registers <gridnova-grid> and
// <gridnova-chart>.
import { define, defineChart, type GridNovaChartElement, type GridNovaElement } from './index';

define();
defineChart();

declare global {
  interface HTMLElementTagNameMap {
    'gridnova-grid': GridNovaElement;
    'gridnova-chart': GridNovaChartElement;
  }
}
