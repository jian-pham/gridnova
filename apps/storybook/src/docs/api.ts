/**
 * The API model read from the core's sources (apps/storybook/api/extract.ts), and lookups on it
 * shared by the reference blocks and the stories' controls.
 */
import model from 'virtual:gridnova-api';
import type { ApiMember, ApiModel, ApiType } from '../../api/extract';

export type { ApiMember, ApiModel, ApiType };

export const api: ApiModel = model;

/** The types that have a reference page of their own, by the page's docs id. */
export const TYPE_PAGES: Record<string, string> = {
  GridOptions: 'api-reference-grid-options--docs',
  ColumnDef: 'api-reference-column-definition--docs',
  Grid: 'api-reference-grid-methods--docs',
  GridEventPayloads: 'api-reference-events--docs',
  GridState: 'api-reference-state--docs',
};

/** A type by name; throws a readable error for a name the core does not export. */
export function typeOf(name: string): ApiType {
  const t = api[name];
  if (!t) throw new Error(`api: gridnova exports no type named "${name}"`);
  return t;
}

/**
 * The members of `type` named in `pick` (in that order), or all of them less `omit`.
 * Names that are not members come back in `missing`.
 */
export function membersOf(
  type: string,
  pick?: readonly string[],
  omit?: readonly string[],
): { members: ApiMember[]; missing: string[] } {
  const all = typeOf(type).members;
  if (!pick) {
    const drop = new Set(omit ?? []);
    return {
      members: all.filter((m) => !drop.has(m.name)),
      missing: [...drop].filter((n) => !all.some((m) => m.name === n)),
    };
  }
  const byName = new Map(all.map((m) => [m.name, m]));
  const members: ApiMember[] = [];
  const missing: string[] = [];
  for (const name of pick) {
    const m = byName.get(name);
    if (m) members.push(m);
    else missing.push(name);
  }
  return { members, missing };
}

/** The events whose handlers can call `cancel()`, from the core's `CancelableEventName`. */
const CANCELABLE = new Set(
  [...(api.CancelableEventName?.type ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]),
);

/** Whether an event can be cancelled. */
export function isCancelable(m: ApiMember): boolean {
  return CANCELABLE.has(m.name);
}

/** A comment's markdown without links into the old single-page API (`[x](#anchor)`). */
export function docText(doc: string): string {
  return doc.replace(/\[([^\]]+)\]\(#[^)]*\)/g, '$1');
}
