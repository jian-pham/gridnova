import type { GridQuery, QueryAssistant, QueryColumn } from 'gridnova';

/**
 * A stand-in for a language model: a few patterns over the column headers and option labels.
 * A real app sends `question` and `context.columns` to its own model and returns its JSON.
 */
export const ruleAssistant: QueryAssistant = (question, context) => {
  const q = question.toLowerCase();
  const byName = (name: string): QueryColumn | undefined =>
    context.columns.find(
      (c) => c.header.toLowerCase() === name.trim() || c.colId.toLowerCase() === name.trim(),
    );
  const out: GridQuery = {};
  const said: string[] = [];

  if (/\b(reset|clear|everything|all rows)\b/.test(q))
    return {
      sort: null,
      filter: null,
      advancedFilter: null,
      quickFilter: null,
      groupBy: null,
      pivot: null,
      message: 'Showing everything',
    };

  // "pivot qty by region and product": rows × columns
  let m = /pivot (\w+) by (\w+)(?: and (\w+))?/.exec(q);
  if (m) {
    const value = byName(m[1]);
    const rows = byName(m[2]);
    const cols = m[3] ? byName(m[3]) : undefined;
    if (value && rows) {
      out.pivot = { rows: [rows.colId], columns: cols ? [cols.colId] : [], values: [value.colId] };
      said.push(`${value.header} by ${rows.header}${cols ? ` and ${cols.header}` : ''}`);
    }
  }

  // "group by region"
  m = /group(?:ed)? by (\w+)/.exec(q);
  if (m && byName(m[1])) {
    out.groupBy = [byName(m[1])!.colId];
    said.push(`grouped by ${byName(m[1])!.header}`);
  }

  // "qty over 10", "price under 500", "qty between 5 and 8"
  const filter: NonNullable<GridQuery['filter']> = {};
  for (const f of q.matchAll(
    /(\w+) (over|above|more than|under|below|less than|between) ([\d.]+)(?: and ([\d.]+))?/g,
  )) {
    const col = byName(f[1]);
    if (!col || col.type !== 'number') continue;
    const op =
      f[2] === 'between' ? 'between' : /over|above|more/.test(f[2]) ? 'gt' : ('lt' as const);
    filter[col.colId] = { op, value: Number(f[3]), value2: f[4] ? Number(f[4]) : undefined };
    said.push(`${col.header} ${f[2]} ${f[3]}${f[4] ? `–${f[4]}` : ''}`);
  }

  // any option label mentioned ("paid", "north", "laptop") filters its column
  for (const col of context.columns) {
    const hits = (col.options ?? []).filter((o) =>
      new RegExp(`\\b${o.label.toLowerCase()}\\b`).test(q),
    );
    if (!hits.length) continue;
    filter[col.colId] = { op: 'in', values: hits.map((o) => o.value) };
    said.push(hits.map((o) => o.label).join(' or '));
  }
  if (Object.keys(filter).length) out.filter = filter;

  // "largest qty first", "sort by price", "newest first"
  m = /(largest|biggest|highest|smallest|lowest) (\w+)/.exec(q);
  if (m && byName(m[2])) {
    out.sort = [{ colId: byName(m[2])!.colId, dir: /small|low/.test(m[1]) ? 'asc' : 'desc' }];
    said.push(`${m[1]} ${byName(m[2])!.header} first`);
  } else if ((m = /sort(?:ed)? by (\w+)(?: (desc|descending))?/.exec(q)) && byName(m[1])) {
    out.sort = [{ colId: byName(m[1])!.colId, dir: m[2] ? 'desc' : 'asc' }];
    said.push(`sorted by ${byName(m[1])!.header}`);
  } else if (/newest|latest/.test(q)) {
    out.sort = [{ colId: 'date', dir: 'desc' }];
    said.push('newest first');
  } else if (/oldest/.test(q)) {
    out.sort = [{ colId: 'date', dir: 'asc' }];
    said.push('oldest first');
  }

  // "by mistake": a column that does not exist, to show how answers are checked
  m = /column (\w+)/.exec(q);
  if (m) out.sort = [{ colId: m[1], dir: 'asc' }];

  if (!said.length && !m) throw new Error('the demo assistant did not understand that');
  out.message = said.join(', ');
  // a model takes a moment
  return new Promise((resolve) => setTimeout(() => resolve(out), 250));
};
