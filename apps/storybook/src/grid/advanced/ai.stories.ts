import type { Meta, StoryObj } from '@storybook/html-vite';
import { agentToolsAs, type AiFillRequest, type SmartPasteHandler } from 'gridnova';
import { ruleAssistant } from '../../demos/ask-assistant';
import { delay, makeOrders, mount, orderColumns, params, REGIONS, type Row } from '../../support';

// The guide is ai.mdx; these are the demos it shows. Every "model" here is a few rules in the
// browser: the grid ships no provider and makes no network call.
const meta: Meta = { title: 'Data Grid/Advanced/AI' };
export default meta;

const columns = orderColumns.filter((c) => !('field' in c) || c.field !== 'vip');

export const Basic: StoryObj = {
  name: 'Natural-language queries',
  parameters: params(
    'Type a question in the status bar, or click one: queryAssistant turns it into sort, filters, grouping and pivot; the grid checks the answer (unknown columns are rejected) and applies it as one undo step. The demo assistant is a few rules; an app calls its own language model.',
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
        'sort by column foo',
        'reset',
      ])
        s.button(bar, question, () => void grid.ask(question));
      s.button(bar, 'Undo', () => grid.undo());
    }),
};

export const ApplyQuery: StoryObj = {
  name: 'Applying a query from code',
  parameters: params(
    'applyQuery checks and applies an answer obtained elsewhere and returns the problems found; getQuery returns the current view in the same shape, which is what the assistant gets as context.current.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'North, largest qty first', () => {
        const errors = grid.applyQuery({
          filter: { region: { op: 'in', values: ['North'] } },
          sort: [{ colId: 'qty', dir: 'desc' }],
        });
        s.log(errors.length ? `rejected: ${errors.join('; ')}` : 'applied');
      });
      s.button(bar, 'Bad column', () => {
        const errors = grid.applyQuery({ sort: [{ colId: 'nope', dir: 'asc' }] });
        s.log(`rejected: ${errors.join('; ')}`);
      });
      s.button(bar, 'getQuery', () => s.log(JSON.stringify(grid.getQuery())));
    }),
};

const COMMENTS = [
  'Fast delivery, thank you!',
  'The box was damaged and nobody answers the phone.',
  'Arrived on the expected day.',
  'Great product, will order again.',
  'Wrong colour, very disappointed.',
  'OK.',
];

/** A stand-in for a model call: a sentiment per row, after a short wait. */
async function fakeSentiment(req: AiFillRequest<Row>): Promise<unknown[]> {
  await delay(600, req.signal);
  return req.rows.map(({ data }) => {
    const text = String(data.comment).toLowerCase();
    if (/great|thank|fast/.test(text)) return 'happy';
    if (/damaged|disappointed|nobody/.test(text)) return 'angry';
    if (text === 'ok.') return new Error('Too short to tell');
    return 'neutral';
  });
}

export const AiColumn: StoryObj = {
  name: 'AI columns',
  parameters: params(
    'Sentiment has ai: rows that come into view without a value are sent in batches to fill (a fake model here, 600 ms per batch), and the values are written to the row. Loading cells show a skeleton; "OK." fails with a message. The header menu has Fill again; the buttons fill every row or change the prompt.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 150 },
          { field: 'comment', header: 'Comment', width: 320 },
          {
            field: 'sentiment',
            header: 'Sentiment',
            width: 130,
            ai: {
              prompt: 'Is the customer happy, neutral or angry? One word.',
              dependsOn: ['comment'],
              batchSize: 10,
              fill: fakeSentiment,
            },
          },
        ],
        rowData: makeOrders(300).map((r, i) => ({ ...r, comment: COMMENTS[i % COMMENTS.length] })),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('aiColumnFilled', (e) =>
        s.log(`aiColumnFilled: ${e.rowIds.length} rows, ${e.errors.length} errors`),
      );
      s.button(bar, 'Fill every row', () => {
        void grid.fillAiColumn('sentiment').then(() => s.log('every row filled'));
      });
      s.button(bar, 'Change the prompt', () =>
        grid.setAiPrompt('sentiment', 'One word: positive, neutral or negative.'),
      );
      s.button(bar, 'Stop', () => s.log(`cancelAiFill: ${grid.cancelAiFill('sentiment')}`));
    }),
};

/** A stand-in for a model: reads "name, region, qty" out of each line of free text. */
const fakeSmartPaste: SmartPasteHandler = async (text, { signal }) => {
  await delay(300, signal);
  return text
    .split(/\n+/)
    .map((line) => {
      const region = REGIONS.find((r) => line.toLowerCase().includes(r.toLowerCase()));
      const qty = /(\d+)\s*(?:pcs|units|x)/i.exec(line)?.[1];
      const customer = /^(?:from:\s*)?([A-Z][\w]*(?: [A-Z][\w.]*)*)/.exec(line.trim())?.[1];
      return { customer, region, qty };
    })
    .filter((r) => r.customer || r.qty);
};

const MAIL = `An Co. in the North wants 12 units
Binh Ltd, South office: 4 pcs
Chi JSC (East) needs 7 units`;

export const SmartPaste: StoryObj = {
  name: 'Smart paste',
  parameters: params(
    "smartPaste turns free text into rows: the button sends the e-mail below to the hook (a fake parser here), which returns objects keyed by column; the grid parses and checks them as a paste. Ctrl+Shift+V and the cell menu's Smart paste use the clipboard.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      s.note(MAIL.replace(/\n/g, ' / '));
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(5),
        getRowId: (r) => r.id ?? `new-${String(r.customer)}`,
        editable: true,
        statusColumn: true,
        smartPaste: fakeSmartPaste,
      });
      s.button(bar, 'Smart paste the e-mail', () => {
        void grid
          .smartPaste({ text: MAIL })
          .then((r) =>
            s.log(
              `added ${r.rowIds.length}; skipped ${r.skipped.join(', ') || 'none'}; ${r.errors.join('; ')}`,
            ),
          );
      });
    }),
};

export const AgentTools: StoryObj = {
  name: 'Agent tools',
  parameters: params(
    "getAgentTools lists the grid's actions as tool definitions (MCP shape) and runAgentTool runs a call, as an agent loop would. The buttons play the agent: list the tools, read rows, summarize a column, set a view, and an edit (edits: true).",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      const options = { edits: true, prefix: 'orders_' };
      const run = (name: string, input: unknown) =>
        void grid
          .runAgentTool(name, input, options)
          .then((r) =>
            s.log(
              `${name}${r.isError ? ' (error)' : ''}: ${r.content[0]?.text.slice(0, 240) ?? ''}`,
            ),
          );
      s.button(bar, 'List tools', () => {
        const tools = grid.getAgentTools(options);
        s.log(`tools: ${tools.map((t) => t.name).join(', ')}`);
        s.log(
          `as Anthropic tools: ${JSON.stringify(agentToolsAs(tools, 'anthropic')[0]).slice(0, 200)}…`,
        );
      });
      s.button(bar, 'read_rows', () => run('orders_read_rows', { limit: 3 }));
      s.button(bar, 'summarize_column', () => run('orders_summarize_column', { colId: 'qty' }));
      s.button(bar, 'set_view', () =>
        run('orders_set_view', { sort: [{ colId: 'price', dir: 'desc' }] }),
      );
      s.button(bar, 'update_cells', () =>
        run('orders_update_cells', { changes: [{ rowId: '1', colId: 'qty', value: 99 }] }),
      );
      s.button(bar, 'Bad call', () => run('orders_summarize_column', { colId: 'nope' }));
    }),
};
