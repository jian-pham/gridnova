// gridnova/modules/formulas: the built-in formula functions.
import type { GridModule } from '../core/modules';
import { FUNCTIONS, LAZY_FUNCTIONS } from '../formula/functions';
import { installFunctions } from '../formula/library';

/**
 * The built-in formula functions (SUM, IF, VLOOKUP, …). Needs `formulaEngineModule`. Without it formulas still work out
 * operators, references and functions added with `registerFunction`; a built-in name gives
 * `#NAME?`. Shared by every grid once any grid or `registerModules` got it. Needed with
 * `gridnova/lite` only.
 */
export const formulaModule: GridModule<'formulas'> = {
  name: 'formulas',
  requires: ['formulaEngine'],
  parts: { functions: FUNCTIONS, lazy: LAZY_FUNCTIONS },
  setup: () => installFunctions(FUNCTIONS, LAZY_FUNCTIONS),
};

export { functionNames as formulaFunctionNames } from '../formula/functions';
