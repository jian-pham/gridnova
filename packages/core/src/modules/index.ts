// gridnova/modules: every feature module, for `gridnova/lite`. Each one also has an entry
// point of its own (`gridnova/modules/excel`, …), which loads only that module.
import type { GridModule } from '../core/modules';
import { excelModule } from './excel';
import { pdfModule } from './pdf';
import { wordModule } from './word';
import { chartsModule } from './charts';
import { pivotModule } from './pivot';
import { formulaModule } from './formulas';
import { clipboardHtmlModule } from './clipboard-html';
import { aiModule } from './ai';

export * from './excel';
export * from './pdf';
export * from './word';
export * from './charts';
export * from './pivot';
export * from './formulas';
export * from './clipboard-html';
export * from './ai';

/** Every feature module: what the `gridnova` entry registers. */
export const allModules: readonly GridModule[] = [
  excelModule,
  pdfModule,
  wordModule,
  chartsModule,
  pivotModule,
  formulaModule,
  clipboardHtmlModule,
  aiModule,
];
