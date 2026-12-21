import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import type { CellUpdate } from './EditService';
import type {
  AgentTool,
  AgentToolOptions,
  AgentToolResult,
  GridQuery,
  JsonSchema,
  RowData,
  RowNode,
} from '../types';
import { setPath, toNumber } from '../utils/value';
import { OPERATORS, describeColumn } from './QueryService';

/**
 * The grid's actions as tools an agent can call: tool definitions with JSON schemas (in the
 * shape MCP lists them) and one function that runs a call against the grid. The app wires
 * them to its own agent loop or MCP server; the grid has no model or network of its own.
 */
export class AgentTools<T> {
  constructor(private readonly g: GridCore<T>) {}

  private dataColumns(): Column<T>[] {
    return this.g.query.dataColumns();
  }

  /** The tool definitions, with this grid's column ids in their schemas. */
  list(o: AgentToolOptions = {}): AgentTool[] {
    const p = o.prefix ?? '';
    const ids = this.dataColumns().map((c) => c.colId);
    const colId: JsonSchema = { type: 'string', enum: ids };
    const condition: JsonSchema = {
      type: 'object',
      description:
        'A condition: { op, value, value2, values }. `between` takes value and value2, `in` takes values; `and` / `or` take conditions.',
      properties: {
        op: { type: 'string', enum: [...OPERATORS] },
        value: {},
        value2: {},
        values: { type: 'array', items: {} },
        conditions: { type: 'array', items: { type: 'object' } },
      },
      required: ['op'],
    };
    const tools: AgentTool[] = [
      {
        name: `${p}describe_grid`,
        description:
          'Describes the grid: its columns (id, header, type, choices), how many rows it shows and has, and the current view (sort, filters, grouping, pivot). Call it first.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      },
      {
        name: `${p}read_rows`,
        description: `Reads rows as the grid shows them now (after its sort and filters), as objects keyed by column id, with each row's id. At most ${o.maxRows ?? 100} rows per call; page with offset.`,
        inputSchema: {
          type: 'object',
          properties: {
            offset: { type: 'integer', minimum: 0, description: 'First row, from 0.' },
            limit: { type: 'integer', minimum: 1, maximum: o.maxRows ?? 100 },
            columns: { type: 'array', items: colId, description: 'Default every column.' },
            formatted: {
              type: 'boolean',
              description: 'Values as the user sees them (formatted text). Default false.',
            },
          },
          additionalProperties: false,
        },
      },
      {
        name: `${p}summarize_column`,
        description:
          'Counts, blanks and distinct values of a column over the rows shown; for numbers also sum, average, min and max; the most common values with their counts.',
        inputSchema: {
          type: 'object',
          properties: { colId },
          required: ['colId'],
          additionalProperties: false,
        },
      },
      {
        name: `${p}set_view`,
        description:
          'Changes what the grid shows: sort, column filters, quick filter, grouping or pivot. Parts left out stay as they are; null clears a part. The user can undo it in one step.',
        inputSchema: {
          type: 'object',
          properties: {
            sort: {
              type: ['array', 'null'],
              items: {
                type: 'object',
                properties: { colId, dir: { type: 'string', enum: ['asc', 'desc'] } },
                required: ['colId', 'dir'],
              },
            },
            filter: {
              type: ['object', 'null'],
              description: 'Column filters by column id; replaces every column filter.',
              propertyNames: colId,
              additionalProperties: condition,
            },
            quickFilter: { type: ['string', 'null'] },
            groupBy: { type: ['array', 'null'], items: { type: 'string' } },
            pivot: {
              type: ['object', 'null'],
              properties: {
                rows: { type: 'array', items: { type: 'string' } },
                columns: { type: 'array', items: { type: 'string' } },
                values: {
                  type: 'array',
                  items: {
                    type: ['string', 'object'],
                    properties: {
                      colId,
                      aggregate: { type: 'string', enum: ['sum', 'avg', 'min', 'max', 'count'] },
                    },
                  },
                },
              },
            },
          },
          additionalProperties: false,
        },
      },
      {
        name: `${p}reset_view`,
        description: 'Clears sort, filters, grouping and pivot.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      },
    ];
    if (o.edits) {
      tools.push(
        {
          name: `${p}update_cells`,
          description:
            'Writes values into cells by row id and column id. Text is parsed as typed text is; validation and read-only cells apply; one undo step.',
          inputSchema: {
            type: 'object',
            properties: {
              changes: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { rowId: { type: 'string' }, colId, value: {} },
                  required: ['rowId', 'colId', 'value'],
                },
              },
            },
            required: ['changes'],
            additionalProperties: false,
          },
        },
        {
          name: `${p}add_rows`,
          description: 'Adds rows: objects keyed by column id. Returns their ids.',
          inputSchema: {
            type: 'object',
            properties: {
              rows: {
                type: 'array',
                items: { type: 'object', propertyNames: colId },
              },
            },
            required: ['rows'],
            additionalProperties: false,
          },
        },
        {
          name: `${p}delete_rows`,
          description: 'Deletes rows by id.',
          inputSchema: {
            type: 'object',
            properties: { rowIds: { type: 'array', items: { type: 'string' } } },
            required: ['rowIds'],
            additionalProperties: false,
          },
        },
      );
    }
    return tools;
  }

  /** Runs one tool call. Bad input or a refused change comes back with `isError`. */
  async run(name: string, input: unknown, o: AgentToolOptions = {}): Promise<AgentToolResult> {
    const p = o.prefix ?? '';
    // another grid's tool (another prefix) is not this one's
    const tool = name.startsWith(p) ? name.slice(p.length) : '';
    const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const ok = (data: unknown): AgentToolResult => ({
      content: [{ type: 'text', text: JSON.stringify(data) }],
      structuredContent: data,
    });
    const fail = (message: string): AgentToolResult => ({
      content: [{ type: 'text', text: message }],
      isError: true,
    });
    const editing = ['update_cells', 'add_rows', 'delete_rows'];
    if (editing.includes(tool) && !o.edits)
      return fail(`The tool ${name} is not offered: edits are off.`);
    try {
      switch (tool) {
        case 'describe_grid':
          return ok(this.describe());
        case 'read_rows':
          return ok(this.read(args, o.maxRows ?? 100));
        case 'summarize_column':
          return ok(this.summarize(String(args.colId)));
        case 'set_view':
          return this.setView(args as GridQuery, ok, fail);
        case 'reset_view':
          return this.setView(
            {
              sort: null,
              filter: null,
              advancedFilter: null,
              quickFilter: null,
              groupBy: null,
              pivot: null,
            },
            ok,
            fail,
          );
        case 'update_cells':
          return ok(this.update(args.changes));
        case 'add_rows':
          return ok(this.add(args.rows));
        case 'delete_rows':
          return ok(this.remove(args.rowIds));
        default:
          return fail(`Unknown tool: ${name}`);
      }
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }

  // ------------------------------------------------------------------ tools

  private rows(): RowNode<T>[] {
    return this.g.display.rows.filter((n) => !n.group && !n.loading && !n.total);
  }

  private describe() {
    const { g } = this;
    return {
      columns: this.dataColumns().map(describeColumn),
      rowsShown: this.rows().length,
      rowsTotal: g.server.active ? undefined : g.rows.allNodes().length,
      view: g.query.current(),
    };
  }

  private column(id: unknown): Column<T> {
    const cols = this.dataColumns();
    const col = cols.find((c) => c.colId === id) ?? cols.find((c) => c.field === id);
    if (!col)
      throw new Error(
        `Unknown column: ${String(id)}. Columns: ${cols.map((c) => c.colId).join(', ')}`,
      );
    return col;
  }

  private read(args: Record<string, unknown>, maxRows: number) {
    const { g } = this;
    const all = this.rows();
    const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
    const limit = Math.min(maxRows, Math.max(1, Math.floor(Number(args.limit) || maxRows)));
    const cols: Column<T>[] = Array.isArray(args.columns)
      ? args.columns.map((c: unknown) => this.column(c))
      : this.dataColumns().filter((c) => !c.hidden);
    const rows = all.slice(offset, offset + limit).map((node) => {
      const out: Record<string, unknown> = { id: node.id };
      for (const c of cols) {
        const v = c.valueOf(node);
        out[c.colId] = args.formatted
          ? v == null
            ? ''
            : c.format(v, g.cellParams(node, c, g.display.rows.indexOf(node)), g.opts.locale)
          : v instanceof Date
            ? v.toISOString()
            : v;
      }
      return out;
    });
    return { offset, total: all.length, rows, more: offset + rows.length < all.length };
  }

  private summarize(colId: string) {
    const col = this.column(colId);
    const values = this.rows().map((n) => col.valueOf(n));
    const filled = values.filter((v) => v !== null && v !== undefined && v !== '');
    const counts = new Map<string, number>();
    for (const v of filled) {
      const k = v instanceof Date ? v.toISOString() : String(v);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([value, count]) => ({ value, count }));
    const out: Record<string, unknown> = {
      colId: col.colId,
      header: col.header,
      count: values.length,
      blanks: values.length - filled.length,
      distinct: counts.size,
      top,
    };
    const nums = filled.map((v) => toNumber(v)).filter((v): v is number => v !== null);
    if (col.type === 'number' && nums.length) {
      const sum = nums.reduce((a, b) => a + b, 0);
      Object.assign(out, {
        sum,
        avg: sum / nums.length,
        min: Math.min(...nums),
        max: Math.max(...nums),
      });
    }
    return out;
  }

  private setView(
    query: GridQuery,
    ok: (d: unknown) => AgentToolResult,
    fail: (m: string) => AgentToolResult,
  ): AgentToolResult {
    const { g } = this;
    const errors = g.query.validate(query);
    if (errors.length) return fail(errors.join('; '));
    g.apiDepth++;
    try {
      g.query.apply(g.query.normalize(query));
    } finally {
      g.apiDepth--;
    }
    return ok({ applied: true, rowsShown: this.rows().length, view: g.query.current() });
  }

  private nodeOf(id: unknown): RowNode<T> | undefined {
    const key = String(id);
    return this.g.rows.get(key) ?? this.g.display.rows.find((n) => n.id === key);
  }

  private update(changes: unknown) {
    const { g } = this;
    if (!Array.isArray(changes)) throw new Error('changes must be an array');
    const items: CellUpdate<T>[] = [];
    const skipped: Array<{ rowId: unknown; colId: unknown; reason: string }> = [];
    for (const ch of changes as Array<Record<string, unknown>>) {
      const node = this.nodeOf(ch?.rowId);
      if (!node) {
        skipped.push({ rowId: ch?.rowId, colId: ch?.colId, reason: 'no such row' });
        continue;
      }
      const col = this.column(ch.colId);
      const rowIndex = g.display.rows.indexOf(node);
      if (!g.isEditable(node, col, rowIndex)) {
        skipped.push({ rowId: ch.rowId, colId: ch.colId, reason: 'read-only' });
        continue;
      }
      const v = typeof ch.value === 'string' ? col.parse(ch.value, node.data) : ch.value;
      items.push({ node, col, value: v });
    }
    g.apiDepth++;
    try {
      return { written: g.edits.apply(items, 'api').length, skipped };
    } finally {
      g.apiDepth--;
    }
  }

  private add(rows: unknown) {
    const { g } = this;
    if (!Array.isArray(rows)) throw new Error('rows must be an array');
    const fresh = (rows as Array<Record<string, unknown>>).map((r) => {
      const row = {} as T;
      for (const [k, v] of Object.entries(r ?? {})) {
        const col = this.column(k);
        if (!col.field) throw new Error(`Column ${col.colId} cannot be written`);
        setPath(row as RowData, col.field, typeof v === 'string' ? col.parse(v, row) : v);
      }
      return row;
    });
    g.apiDepth++;
    try {
      return { rowIds: g.data.addRows(fresh, {}).map((n) => n.id) };
    } finally {
      g.apiDepth--;
    }
  }

  private remove(ids: unknown) {
    const { g } = this;
    if (!Array.isArray(ids)) throw new Error('rowIds must be an array');
    const nodes = ids.map((id) => this.nodeOf(id)).filter((n): n is RowNode<T> => !!n);
    g.apiDepth++;
    try {
      return { deleted: g.data.deleteRows(nodes).map((n) => n.id) };
    } finally {
      g.apiDepth--;
    }
  }
}

/**
 * Tool definitions in the shape another API takes: `anthropic` (Messages API `tools`:
 * `input_schema`), `openai` (Chat Completions `tools`: `{ type: 'function', function }`), or
 * `mcp` (as given).
 */
export function agentToolsAs(
  tools: AgentTool[],
  shape: 'mcp' | 'anthropic' | 'openai',
): Array<Record<string, unknown>> {
  if (shape === 'anthropic')
    return tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema,
    }));
  if (shape === 'openai')
    return tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.inputSchema },
    }));
  return tools.map((t) => ({ ...t }));
}
