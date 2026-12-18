/* eslint-disable @typescript-eslint/no-explicit-any */
import type { FormulaFunction } from './formula';
import type { LazyContext } from './functions';

// The built-in functions formulas can call. Empty until the formula module is set up
// (`gridnova` does it on import; `gridnova/lite` with `formulaModule`), so that the engine
// does not pull the function library (functions.ts) into a light bundle.

/** Built-in functions that get worked-out arguments, by upper-case name. */
export const FUNCTIONS: Record<string, FormulaFunction> = {};

/** Built-in functions that choose which arguments to work out (IF, IFERROR, ROW, …). */
export const LAZY_FUNCTIONS: Record<string, (ctx: LazyContext) => any> = {};

/** Fills the library (the formula module's setup). */
export function installFunctions(
  functions: Record<string, FormulaFunction>,
  lazy: Record<string, (ctx: LazyContext) => any>,
): void {
  Object.assign(FUNCTIONS, functions);
  Object.assign(LAZY_FUNCTIONS, lazy);
}
