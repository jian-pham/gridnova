/**
 * Storybook controls for grid options, described from the core's JSDoc (see api.ts), so a
 * demo's Controls panel shows the same text, type and default as the reference.
 *
 *   const controls = controlsFor('GridOptions', ['fitColumns', 'rowHeight']);
 *   export const Try: StoryObj = {
 *     ...controls,
 *     render: (args, ctx) => mount(ctx, (s) => s.grid({ columns, rowData, ...args })),
 *   };
 *
 * Column options go under a prefix and come back out with `argsWith`:
 *
 *   controlsFor('ColumnDef', ['width', 'resizable'], { prefix: 'qty.' })
 *   { field: 'qty', ...argsWith(args, 'qty.') }
 */
import type { ArgTypes } from '@storybook/html-vite';
import { docText, membersOf, type ApiMember } from './api';

type Control = NonNullable<ArgTypes[string]['control']>;

/** The string literals of a union type (`'a' | 'b'`), or null when it is anything else. */
function literals(type: string): string[] | null {
  const parts = type.split('|').map((p) => p.trim());
  const out: string[] = [];
  for (const p of parts) {
    const m = /^'([^']*)'$/.exec(p);
    if (!m) return null;
    out.push(m[1]);
  }
  return out.length ? out : null;
}

function controlOf(m: ApiMember): Control | false {
  const t = m.type.trim();
  if (t === 'boolean') return 'boolean';
  if (t === 'number') return 'number';
  if (t === 'string') return 'text';
  const lits = literals(t);
  if (lits) return { type: 'select' } as Control;
  // `boolean | Options`: on or off from here; the object form is for code
  if (/^boolean\s*\|/.test(t) || /\|\s*boolean$/.test(t)) return 'boolean';
  if (/^number\s*\|/.test(t) && !t.includes('=>')) return 'number';
  return false;
}

function defaultArg(m: ApiMember): unknown {
  const d = m.default;
  if (d === undefined) return undefined;
  if (d === 'true') return true;
  if (d === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(d)) return Number(d);
  const lit = /^'([^']*)'$/.exec(d);
  if (lit) return lit[1];
  if (literals(m.type)?.includes(d)) return d;
  return undefined;
}

export interface ControlsOptions {
  /** Put before every arg name (for column options: `'qty.'`). */
  prefix?: string;
  /** Start values that differ from the option's default. */
  args?: Record<string, unknown>;
  /** Category heading in the Controls panel. Default: the type's name. */
  category?: string;
}

/**
 * `argTypes` and `args` for the members `names` of `type`. Throws when a name is not a member,
 * so a renamed option fails the smoke test instead of showing a dead control.
 */
export function controlsFor(
  type: string,
  names: readonly string[],
  options: ControlsOptions = {},
): { argTypes: ArgTypes; args: Record<string, unknown> } {
  const { members, missing } = membersOf(type, names);
  if (missing.length) throw new Error(`controlsFor: ${type} has no ${missing.join(', ')}`);
  const prefix = options.prefix ?? '';
  const argTypes: ArgTypes = {};
  const args: Record<string, unknown> = {};
  for (const m of members) {
    const key = `${prefix}${m.name}`;
    const control = controlOf(m);
    const lits = literals(m.type.trim());
    argTypes[key] = {
      name: key,
      description: docText(m.doc),
      control,
      ...(lits ? { options: lits } : {}),
      table: {
        category: options.category ?? type,
        type: { summary: m.type },
        ...(m.default !== undefined ? { defaultValue: { summary: m.default } } : {}),
      },
    };
    const start = options.args && key in options.args ? options.args[key] : defaultArg(m);
    if (start !== undefined) args[key] = start;
  }
  return { argTypes, args };
}

/** The args whose name starts with `prefix`, with it taken off; undefined ones left out. */
export function argsWith(args: Record<string, unknown>, prefix: string): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(args)
      .filter(([k, v]) => k.startsWith(prefix) && v !== undefined)
      .map(([k, v]) => [k.slice(prefix.length), v]),
  );
}

/** The args without a prefix (`.` in the name), for grid options next to column ones. */
export function gridArgs(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(args).filter(([k, v]) => !k.includes('.') && v !== undefined),
  );
}

/** Two sets of controls as one. */
export function mergeControls(
  ...sets: Array<{ argTypes: ArgTypes; args: Record<string, unknown> }>
): { argTypes: ArgTypes; args: Record<string, unknown> } {
  return {
    argTypes: Object.assign({}, ...sets.map((s) => s.argTypes)),
    args: Object.assign({}, ...sets.map((s) => s.args)),
  };
}
