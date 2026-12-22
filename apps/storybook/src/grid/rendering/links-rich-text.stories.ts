import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, params, type Row } from '../../support';

// The guide is links-rich-text.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rendering/Links & rich text' };
export default meta;

const SITES = [
  'https://example.com/orders',
  'https://developer.mozilla.org/en-US/docs/Web/API',
  'mailto:sales@example.com',
  'javascript:alert(1)',
];

const linkRows: Row[] = makeOrders(40).map((r, i) => ({ ...r, site: SITES[i % SITES.length] }));

export const Links: StoryObj = {
  parameters: params(
    "renderer: 'link' shows the value as a link. A click selects the cell; Ctrl+click, a middle click or Ctrl+Enter opens it. The javascript: address is shown as plain text.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'site', header: 'Address', width: 300, renderer: 'link' },
          {
            colId: 'siteLabel',
            field: 'site',
            header: 'Label',
            width: 200,
            renderer: 'link',
            link: { label: (url) => url.replace(/^(https?:\/\/|mailto:)/, '').split('/')[0]! },
          },
        ],
        rowData: linkRows,
        getRowId: (r) => r.id,
      });
    }),
};

export const OpenYourWay: StoryObj = {
  name: 'Open links your way',
  parameters: params(
    'beforeLinkOpen fires before a link opens: here cancel() stops it and the log shows the address instead, as a router or a confirmation would.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'site', header: 'Address', width: 300, renderer: 'link' },
        ],
        rowData: linkRows,
        getRowId: (r) => r.id,
      });
      grid.on('beforeLinkOpen', (e) => {
        e.cancel();
        s.log(`beforeLinkOpen ${e.url} (row ${e.rowId})`);
      });
    }),
};

export const RichText: StoryObj = {
  name: 'Rich text',
  parameters: params(
    'A cell value of { richText: [runs] } is drawn run by run: bold, italic, colored. Sorting, filtering and copy read the plain text. Edit a note: the runs around what you type keep their look.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'note', header: 'Note', width: 320, richText: true, editable: true },
        ],
        rowData: makeOrders(30).map((r, i) => ({
          ...r,
          note:
            i % 3 === 0
              ? {
                  richText: [
                    { text: 'Due ' },
                    { text: 'today', bold: true, color: '#dc2626' },
                    { text: ', call first', italic: true },
                  ],
                }
              : i % 3 === 1
                ? {
                    richText: [
                      { text: 'Ship ' },
                      { text: 'cold chain', underline: true },
                      { text: ' only', color: '#2563eb' },
                    ],
                  }
                : 'Plain text note',
        })),
        getRowId: (r) => r.id,
      });
    }),
};
