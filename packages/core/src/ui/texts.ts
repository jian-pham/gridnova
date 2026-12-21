import type { GridOptions } from '../types';

/** What the texts of the controls read of a grid, whatever its row type. */
export interface TextSource {
  getOptions(): Readonly<Pick<GridOptions, 'localeText' | 'locale' | 'rtl'>>;
}

/**
 * A text of the new controls: the app's `localeText[key]` when it gives one, else the English
 * `fallback`
 * (the same as `DEFAULT_LOCALE_TEXT[key]`). `{name}` in it takes `vars.name`.
 */
export function textOf(
  api: TextSource | undefined,
  key: string,
  fallback: string,
  vars?: Record<string, string | number>,
): string {
  const own = (api?.getOptions().localeText as Record<string, string> | undefined)?.[key];
  let out = typeof own === 'string' ? own : fallback;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}
