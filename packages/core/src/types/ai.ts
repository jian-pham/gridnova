/**
 * Hooks for language models. The grid has no provider, key or network of its own: the app
 * passes functions that call its own model, and the grid checks what comes back.
 */
import type { RowData } from './common';
import type { QueryColumn } from './query';
import type { DataSourceParams } from './server';

// ------------------------------------------------------------------ AI column

/** One row an AI column asks a value for. */
export interface AiFillRow<T = RowData> {
  /** The row id (`getRowId`). */
  id: string;
  /** The row's data, as the grid holds it. */
  data: T;
}

/** What an AI column's `fill` gets: a batch of rows that need a value. */
export interface AiFillRequest<T = RowData> {
  /** The id of the AI column being filled. */
  colId: string;
  /** The column's header text. */
  header: string;
  /** The column's prompt (`ai.prompt`, or the one `setAiPrompt` set). */
  prompt?: string;
  /** The rows that need a value, at most `batchSize` of them. */
  rows: AiFillRow<T>[];
  /** The grid's columns, as the query assistant sees them: to describe a row to the model. */
  columns: QueryColumn[];
  /** Aborted when the column is filled again, the rows change or the grid is destroyed. */
  signal: AbortSignal;
}

/**
 * The values of a batch: in the order of `request.rows`, or by row id. An `Error` (or
 * `{ error: 'message' }`) marks that row's cell as failed; `undefined` leaves the row for the
 * next fill.
 */
export type AiFillResult = unknown[] | Record<string, unknown>;

/**
 * What an AI column's `fillServer` gets: rows of a `dataSource` for the server to fill and
 * store, the loaded ones or every row of the grid's query.
 */
export interface AiServerFillRequest {
  /** The id of the AI column being filled. */
  colId: string;
  /** The column's header text. */
  header: string;
  /** The column's prompt (`ai.prompt`, or the one `setAiPrompt` set). */
  prompt?: string;
  /** The column's field: where the server writes the values. */
  field: string;
  /**
   * Ids of the rows to fill: rows drawn without a value, or asked again. Absent: every row
   * `query` matches (only those without a value unless `refill`).
   */
  rowIds?: string[];
  /** Fill rows that have a value too: the column is filled again (prompt changed, Fill again). */
  refill: boolean;
  /** The rows the grid shows, as a data source request names them. */
  query: Pick<DataSourceParams, 'sort' | 'filter' | 'quickFilter' | 'advancedFilter' | 'groupBy'>;
  /** The grid's columns, as the query assistant sees them: to describe a row to the model. */
  columns: QueryColumn[];
  /**
   * Aborted when the column is filled again, the rows change, the fill is cancelled
   * (`cancelAiFill`) or the grid is destroyed.
   */
  signal: AbortSignal;
  /**
   * Only when every row of `query` is filled (no `rowIds`): tells the grid how far the fill
   * is, for the progress bar in the column header. Call it as often as you like; calls after
   * the fill ended are ignored.
   */
  report?: (progress: AiFillProgress) => void;
}

/** How far a fill of every server row is (`AiServerFillRequest.report`). */
export interface AiFillProgress {
  /** Rows filled so far. */
  done: number;
  /** Rows to fill in all, when the server knows: without it the bar shows no share. */
  total?: number;
}

/** `ColumnDef.ai`: the column's values come from a hook, row by row. */
export interface AiColumnOptions<T = RowData> {
  /**
   * Gets values for a batch of rows, typically from the app's language model. Optional with
   * `fillServer` and a data source.
   */
  fill?: (request: AiFillRequest<T>) => AiFillResult | Promise<AiFillResult>;
  /**
   * With a `dataSource`: the server fills the rows and stores the values, the grid shows
   * them. Used instead of `fill` while the grid has a data source. Resolve when done; the
   * grid then loads its rows again. Values or errors by row id (as `fill` returns them) show
   * at once; a row left out is read from the server.
   */
  fillServer?: (request: AiServerFillRequest) => AiFillResult | void | Promise<AiFillResult | void>;
  /** The instruction for the model, passed to `fill` (the grid does not read it). */
  prompt?: string;
  /**
   * Rows per call.
   * @defaultValue 20
   */
  batchSize?: number;
  /**
   * Calls running at once, per column.
   * @defaultValue 2
   */
  concurrency?: number;
  /**
   * Column ids whose change makes a row's value stale, so it is filled again. Default: any
   * other column of the row. `[]`: never.
   */
  dependsOn?: string[];
}

// ------------------------------------------------------------------ smart paste

/** What the `smartPaste` hook gets. */
export interface SmartPasteContext {
  /** The columns that can take values (editable data columns). */
  columns: QueryColumn[];
  /** Where the values go: new rows, or the rows from the focused one down. */
  into: 'new' | 'rows';
  /** The grid's `locale` option, when set. */
  locale?: string;
  /** Today as `YYYY-MM-DD`. */
  today: string;
  /** Aborted when another smart paste starts; the grid then ignores this answer. */
  signal: AbortSignal;
}

/**
 * Turns free text (an e-mail, an address block, a chat message) into rows: an array of
 * objects keyed by column id (or field). Typically calls the app's language model.
 */
export type SmartPasteHandler = (
  text: string,
  context: SmartPasteContext,
) => Array<Record<string, unknown>> | Promise<Array<Record<string, unknown>>>;

/** `grid.smartPaste()` options. */
export interface SmartPasteOptions {
  /** The text. Default the system clipboard (the browser may ask the user). */
  text?: string;
  /**
   * `new`: add the rows; `rows`: write them from the focused row down.
   * @defaultValue 'new'
   */
  into?: 'new' | 'rows';
}

/** What `grid.smartPaste()` resolves with. */
export interface SmartPasteResult {
  /** The rows the hook returned. */
  rows: Array<Record<string, unknown>>;
  /** Ids of the rows added or changed. */
  rowIds: string[];
  /** Values that were left out: unknown columns, read-only cells, values that did not parse. */
  skipped: string[];
  /**
   * Why nothing was pasted: no `smartPaste` hook, empty text, a failed or cancelled call, or
   * an answer that is not an array of objects. Empty on success.
   */
  errors: string[];
}

// ------------------------------------------------------------------ agent tools

/** A JSON Schema object, as tool definitions carry it. */
export type JsonSchema = { [key: string]: unknown };

/**
 * A tool an agent can call, in the shape MCP lists tools (`tools/list`). See `agentToolsAs`
 * for the shapes other APIs take.
 */
export interface AgentTool {
  /** The tool's name, with the `prefix` option in front (`orders_read_rows`). */
  name: string;
  /** What the tool does, written for the model. */
  description: string;
  /** A JSON Schema of the tool's arguments. */
  inputSchema: JsonSchema;
}

/** What running a tool returns, in the shape of an MCP `tools/call` result. */
export interface AgentToolResult {
  /** The result as one text part: JSON data, or the error message. */
  content: Array<{ type: 'text'; text: string }>;
  /** The same as data, for code. */
  structuredContent?: unknown;
  /** True when the input was bad or the change was refused; `content` then says why. */
  isError?: boolean;
}

/** `grid.getAgentTools()` options. */
export interface AgentToolOptions {
  /**
   * Also offer tools that change rows (edit cells, add and delete rows).
   * @defaultValue false
   */
  edits?: boolean;
  /**
   * Put before every tool name, for several grids in one agent: `orders_`.
   * @defaultValue ''
   */
  prefix?: string;
  /**
   * Most rows `read_rows` returns in one call.
   * @defaultValue 100
   */
  maxRows?: number;
}
