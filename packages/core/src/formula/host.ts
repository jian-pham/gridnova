// What the core keeps of formulas: a grid's functions, names and flags, with no parser. The
// parser and the evaluator are the formula engine module's (`gridnova/modules/formula-engine`):
// its setup installs them here, as the formulas module fills the function library, so that a
// display grid without formulas does not carry them.
import { missingModule } from '../core/modules';
import { FUNCTIONS } from './library';
import type { FormulaFunction, FormulaScope, Node } from './formula';
import type { FormulaErrorCode } from './values';

/** Parses (with a cache) and works out formulas for one host. */
export interface FormulaRunner {
  compile(src: string): Node;
  check(src: string): FormulaErrorCode | null;
  evaluate(src: string, scope: FormulaScope, keepArray?: boolean): unknown;
}

/** The formula engine module's code, as the core calls it. */
export interface FormulaRuntime {
  /** A runner working with a host's functions, names and flags. */
  runner(host: FormulaHost): FormulaRunner;
  parseFormula: typeof import('./formula').parseFormula;
  rewriteReferences: typeof import('./formula').rewriteReferences;
  shiftReferences: typeof import('./formula').shiftReferences;
}

let installed: FormulaRuntime | undefined;

/** Installs the parser and the evaluator (the formula engine module's setup). */
export function installFormulaRuntime(runtime: FormulaRuntime): void {
  installed = runtime;
}

/** The parser and the evaluator; throws the error naming the module's import without them. */
export function formulaRuntime(): FormulaRuntime {
  if (!installed) throw missingModule('formulaEngine');
  return installed;
}

/**
 * The formulas of one grid: its functions, names and flags. Working a formula out needs the
 * formula engine module; reading the flags (the views do on every render) does not.
 */
export class FormulaHost {
  readonly functions = new Map<string, FormulaFunction>(Object.entries(FUNCTIONS));
  /**
   * Set once any formula read cells by address, or may give a range that spills: views then
   * redraw every row after a change, and results are kept per data version.
   */
  usesCells = false;
  /** Formulas read dates as Excel serial numbers (`dateSerials`). */
  serialDates = false;
  /** Named ranges and constants of this grid: upper-case name → formula without `=`. */
  readonly names = new Map<string, string>();
  /** Names shared by every sheet of a workbook; the grid's own names win. */
  sharedNames?: () => ReadonlyMap<string, string> | undefined;
  private runner?: FormulaRunner;

  /** The formula a name stands for (without `=`), the grid's own before the workbook's. */
  nameFormula(name: string): string | undefined {
    const upper = name.toUpperCase();
    return this.names.get(upper) ?? this.sharedNames?.()?.get(upper);
  }

  /** Parses a formula (without `=`), or throws its `FormulaError`. */
  compile(src: string): Node {
    return this.run().compile(src);
  }

  /** Checks a formula's syntax. Returns null when it parses, else the error code. */
  check(src: string): FormulaErrorCode | null {
    return this.run().check(src);
  }

  /**
   * The value of a formula, or its error code (`#VALUE!`, …) as text. With `keepArray` a
   * result of more than one cell comes back as rows of values, for spilling.
   */
  evaluate(src: string, scope: FormulaScope, keepArray = false): unknown {
    return this.run().evaluate(src, scope, keepArray);
  }

  private run(): FormulaRunner {
    return (this.runner ??= formulaRuntime().runner(this));
  }
}
