// Side-effect entry: `import 'gridnova-element/define-chart'` registers <gridnova-chart>.
import { defineChart, type GridNovaChartElement } from './chart';

defineChart();

declare global {
  interface HTMLElementTagNameMap {
    'gridnova-chart': GridNovaChartElement;
  }
}
