import type { ColumnType, CompareOperator, ValidationRule } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { LocaleText } from '../core/locale';
import { fillText } from '../core/locale';
import { isBlank, textCollator, toDate, toDateInputValue, toNumber } from '../utils/value';
import { plainValue } from '../utils/richText';

type Kind = 'number' | 'date' | 'text';

/**
 * Runs a column's `rules` on a value that is not blank. Returns the first failing rule's
 * message, or null when every rule passes.
 */
export function checkRules<T>(
  g: GridCore<T>,
  col: Column<T>,
  row: T,
  value: unknown,
): string | null {
  for (const rule of col.def.rules ?? []) {
    // rules read rich text as its text; a custom rule gets the value as it is
    const failed = failure(g, col, row, rule.type === 'custom' ? value : plainValue(value), rule);
    if (failed) return failed;
  }
  return null;
}

function failure<T>(
  g: GridCore<T>,
  col: Column<T>,
  row: T,
  value: unknown,
  rule: ValidationRule<T>,
): string | null {
  const vars: Record<string, string | number> = { column: col.header, value: '' };
  const say = (key: keyof LocaleText): string =>
    rule.message ? fillText(rule.message, vars) : g.text(key, vars);

  switch (rule.type) {
    case 'min':
    case 'max': {
      vars.value = shown(rule.value);
      const kind = kindOf(col.type, rule.value);
      const diff = compare(read(value, kind), read(rule.value, kind), kind);
      const ok =
        diff !== null &&
        (rule.type === 'min'
          ? rule.exclusive
            ? diff > 0
            : diff >= 0
          : rule.exclusive
            ? diff < 0
            : diff <= 0);
      if (ok) return null;
      if (rule.type === 'min') return say(rule.exclusive ? 'ruleMinExclusive' : 'ruleMin');
      return say(rule.exclusive ? 'ruleMaxExclusive' : 'ruleMax');
    }
    case 'minLength':
    case 'maxLength': {
      vars.value = rule.value;
      const length = String(value).length;
      if (rule.type === 'minLength' ? length >= rule.value : length <= rule.value) return null;
      return say(rule.type === 'minLength' ? 'ruleMinLength' : 'ruleMaxLength');
    }
    case 'pattern': {
      // a /g or /y expression keeps lastIndex between calls; start from 0 every time
      rule.value.lastIndex = 0;
      return rule.value.test(String(value)) ? null : say('rulePattern');
    }
    case 'compare': {
      const other = g.dataColumn(rule.column);
      let otherValue = other
        ? other.getValue(row)
        : (row as Record<string, unknown> | null)?.[rule.column];
      if (other?.isFormulaText(otherValue)) otherValue = other.evaluate(otherValue.slice(1), row);
      if (isBlank(otherValue)) return null;
      vars.op = rule.op;
      vars.other = other?.header ?? rule.column;
      const kind = kindOf(col.type, otherValue);
      const diff = compare(read(value, kind), read(otherValue, kind), kind);
      return diff !== null && holds(diff, rule.op) ? null : say('ruleCompare');
    }
    case 'custom':
      return rule.fn(value, row) ? null : fillText(rule.message, vars);
    case 'inOptions': {
      // a lookup without `options` has no list to hold the value against
      if (!col.def.options) return null;
      vars.value = shown(value);
      return col.optionsFor(row).some((o) => o.value === value) ? null : say('ruleInOptions');
    }
  }
}

/** The column's type decides; an untyped column follows the type of what it is compared with. */
function kindOf(type: ColumnType, other: unknown): Kind {
  if (type === 'number' || type === 'date') return type;
  if (typeof other === 'number') return 'number';
  if (other instanceof Date) return 'date';
  return 'text';
}

function read(v: unknown, kind: Kind): number | string | null {
  if (kind === 'number') return toNumber(v);
  if (kind === 'date') return toDate(v)?.getTime() ?? null;
  return String(v);
}

/** Negative, zero or positive; null when either side cannot be read. */
function compare(a: number | string | null, b: number | string | null, kind: Kind): number | null {
  if (a === null || b === null) return null;
  if (kind === 'text') return textCollator.compare(String(a), String(b));
  return (a as number) - (b as number);
}

function holds(diff: number, op: CompareOperator): boolean {
  switch (op) {
    case '=':
      return diff === 0;
    case '!=':
      return diff !== 0;
    case '<':
      return diff < 0;
    case '<=':
      return diff <= 0;
    case '>':
      return diff > 0;
    case '>=':
      return diff >= 0;
  }
}

function shown(v: unknown): string {
  return v instanceof Date ? toDateInputValue(v) : String(v);
}
