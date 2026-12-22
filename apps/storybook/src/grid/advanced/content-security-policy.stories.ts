import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is content-security-policy.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Advanced/Content Security Policy' };
export default meta;

export const Basic: StoryObj = {
  name: 'No inline styles',
  parameters: params(
    "The grid sets styles through the CSSOM (element.style), which a policy without 'unsafe-inline' allows, and adds no <style> element. The log counts the <style> elements inside the grid after grouping, a menu and a filter popup could have added some.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        filterRow: true,
        cspNonce: 'storybook-nonce',
      });
      s.button(bar, 'Count <style> elements', () => {
        const n = grid.elements.root.querySelectorAll('style').length;
        s.log(`<style> elements in the grid: ${n}`);
      });
    }),
};

export const Print: StoryObj = {
  name: 'Printing',
  parameters: params(
    'print() writes its page into a frame with a constructed stylesheet, which the policy does not refuse. getPrintHtml() returns the page with a <style> element, for printing your own way.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        cspNonce: 'storybook-nonce',
      });
      s.button(bar, 'Print', () => {
        void grid.print({ title: 'Orders' });
      });
      s.button(bar, 'Print HTML', () => {
        const html = grid.getPrintHtml({ title: 'Orders' });
        s.log(`style attributes in the print page: ${(html.match(/\sstyle="/g) ?? []).length}`);
      });
    }),
};
