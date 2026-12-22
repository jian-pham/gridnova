// gridnova/modules/formula-engine: the formula parser and evaluator.
import type { GridModule } from '../core/modules';
import {
  FormulaEngine,
  parseFormula,
  rewriteReferences,
  shiftReferences,
} from '../formula/formula';
import { installFormulaRuntime } from '../formula/host';

/**
 * Works out formulas: `formula` columns, formulas typed into `formulas` columns, named
 * ranges and spreadsheet mode, with operators, cell references and functions added with
 * `registerFunction`. The built-in functions (SUM, IF, …) are `formulaModule`, which needs
 * this one. `gridnova` and `gridnova/lite` register it; without it a grid with formulas
 * throws an error naming the import.
 */
export const formulaEngineModule: GridModule<'formulaEngine'> = {
  name: 'formulaEngine',
  setup: () =>
    installFormulaRuntime({
      runner: (host) => new FormulaEngine(host),
      parseFormula,
      rewriteReferences,
      shiftReferences,
    }),
};
