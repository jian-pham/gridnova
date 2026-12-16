import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, GridQuery, QueryAssistant, QueryColumn } from 'gridnova';
import {
  describe,
  makeOrders,
  money,
  mount,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../support';

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

/**
 * A stand-in for a language model: a few patterns over the column headers and option labels.
 * A real app sends `question` and `context.columns` to its own model and returns its JSON.
 */
const ruleAssistant: QueryAssistant = (question, context) => {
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

const meta: Meta = { title: 'Natural-language queries' };
export default meta;

export const AskTheGrid: StoryObj = {
  name: 'Ask the grid',
  parameters: describe(
    'queryAssistant turns a question into sort, filters, grouping and pivot; the grid checks the answer (unknown columns are rejected) and applies it as one undo step. Try "paid laptop orders with qty over 10, largest price first", "group by region", "pivot qty by region and product", "sort by column foo" (rejected) or "reset". This demo assistant is a few rules; an app calls its own language model.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(2000),
        getRowId: (r) => r.id,
        queryAssistant: ruleAssistant,
        statusBar: true,
      });
      grid.on('queryAnswered', (e) =>
        s.log(
          e.applied
            ? `"${e.question}" → ${JSON.stringify({ ...e.query, message: undefined })}`
            : `"${e.question}" rejected: ${e.errors.join('; ')}`,
        ),
      );
      for (const question of [
        'paid orders with qty over 15, newest first',
        'group by region',
        'pivot qty by region and product',
        'reset',
      ])
        s.button(bar, question, () => void grid.ask(question));
      s.button(bar, 'Undo', () => grid.undo());
    }),
};
