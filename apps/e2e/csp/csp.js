// Drives the grid through the features that draw or move things, under the policy the page is
// served with (serve.mjs). The test reads window.cspSteps and the violations the page reports.
/* global GridNova, document, window, requestAnimationFrame, setTimeout, Event, KeyboardEvent, MouseEvent */
(async () => {
  const violations = [];
  document.addEventListener('securitypolicyviolation', (e) => {
    violations.push(
      `${e.violatedDirective}: ${e.sourceFile || ''}:${e.lineNumber}:${e.columnNumber} ${e.sample || ''}`.trim(),
    );
  });
  const steps = [];
  window.cspSteps = steps;
  window.cspViolations = violations;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const step = async (name, fn) => {
    try {
      await fn();
      await frame();
      steps.push(name);
    } catch (e) {
      steps.push(`${name} FAILED: ${e && e.message}`);
    }
  };
  const regions = ['North', 'South', 'East', 'West'];
  const rowData = Array.from({ length: 400 }, (_, i) => ({
    id: i + 1,
    region: regions[i % 4],
    product: `Item ${i % 7}`,
    qty: (i * 7) % 50,
    price: ((i * 13) % 100) + 0.5,
    date: new Date(2026, i % 12, (i % 28) + 1),
    done: i % 3 === 0,
  }));
  const { createGrid } = GridNova;
  const host = document.getElementById('grid');
  let grid;
  await step('create', () => {
    grid = createGrid(host, {
      columns: [
        { field: 'id', pinned: 'left', width: 70, checkboxSelection: true },
        {
          header: 'Order',
          children: [
            { field: 'region', editor: 'select', options: regions, filter: 'set' },
            { field: 'product', tooltip: true, richText: true, editable: true },
          ],
        },
        { field: 'qty', type: 'number', aggregate: 'sum', editable: true, sparkline: undefined },
        { field: 'price', type: 'number', aggregate: 'avg', cellStyle: { color: 'rebeccapurple' } },
        { field: 'date', type: 'date', editable: true },
        { field: 'done', type: 'boolean', editable: true, pinned: 'right' },
      ],
      rowData,
      getRowId: (r) => r.id,
      rowSelection: 'multiple',
      enableRangeSelection: true,
      statusBar: true,
      toolbar: true,
      findBar: true,
      sidePanel: true,
      filterRow: true,
      notes: true,
      userFormatting: true,
      pasteFormats: true,
      pasteMerges: true,
      stickyGroupRows: true,
      groupTotalRow: 'bottom',
      grandTotalRow: 'bottom',
      conditionalFormats: [{ columns: ['qty'], when: { op: 'gt', value: 40 }, style: 'positive' }],
    });
  });
  await step('scroll', () => {
    host.querySelector('.gn-scroller').scrollTop = 2000;
  });
  await step('group', () => grid.setGroupBy(['region']));
  await step('scroll grouped', () => {
    host.querySelector('.gn-scroller').scrollTop = 600;
  });
  await step('sort', () => grid.setSortModel([{ colId: 'qty', dir: 'desc' }]));
  await step('filter menu', () => grid.openFilterMenu('region'));
  await step('close filter menu', () => grid.closeFilterMenu());
  await step('header menu', () => grid.openHeaderMenu('qty'));
  await step('close menu', () => grid.closeMenu());
  await step('ungroup', () => grid.setGroupBy([]));
  await step('range', () =>
    grid.setSelectedRange({ startRow: 1, endRow: 6, startCol: 2, endCol: 4 }),
  );
  await step('chart', () => grid.openChart({ type: 'bar' }));
  await step('chart in container', () =>
    grid.openChart({ type: 'pie', container: document.getElementById('chart') }),
  );
  await step('edit select', () => {
    grid.setFocusedCell(2, 'region');
    grid.startEditing();
  });
  await step('stop edit', () => grid.stopEditing());
  await step('edit date', () => {
    grid.setFocusedCell(2, 'date');
    grid.startEditing();
  });
  await step('stop edit date', () => grid.stopEditing(true));
  await step('find', () => grid.openFind());
  await step('close find', () => grid.closeFind());
  await step('side panel', () => grid.openSidePanel('columns'));
  await step('close side panel', () => grid.closeSidePanel());
  await step('note', () => grid.setNote(3, 'qty', 'Checked'));
  await step('cell format', () =>
    grid.setCellFormat(
      { startRow: 0, endRow: 1, startCol: 1, endCol: 2 },
      { bold: true, fill: '#ffe' },
    ),
  );
  await step('copy with formats', () => {
    if (!grid.getSelectionHtml().includes('<table')) throw new Error('no HTML');
  });
  // the clipboard's HTML is parsed (style attributes and a style element in it) and its
  // formats drawn: nothing may be refused
  await step('paste with formats', () => {
    grid.setSelectedRange({ startRow: 2, endRow: 2, startCol: 3, endCol: 3 });
    grid.pasteText(
      '7',
      '<style>td{color:black}.a{color:red}</style><table><tr>' +
        '<td class="a" style="font-weight:bold;background:#ffe">7</td></tr></table>',
    );
    if (!grid.getCellFormats().some((e) => e.format.color === '#ff0000' && e.format.bold))
      throw new Error('formats not pasted');
  });
  // rich text drawn through the CSSOM, pasted in part, and a pasted table merged
  await step('rich text', () => {
    grid.setValue(grid.getNodeAt(0).id, 'product', {
      richText: [{ text: 'Rich ' }, { text: 'text', bold: true, color: '#b91c1c' }],
    });
    if (!host.querySelector('.gn-run')) throw new Error('rich text not drawn');
  });
  await step('paste rich text and merges', () => {
    grid.setFocusedCell(4, 'product');
    grid.pasteText(
      'Big deal',
      '<table><tr><td>Big <b style="color:red">deal</b></td></tr></table>',
    );
    if (!host.querySelectorAll('.gn-run').length) throw new Error('rich text not pasted');
    grid.setFocusedCell(6, 'qty');
    grid.pasteText('7\t\n', '<table><tr><td colspan="2">7</td></tr></table>');
    if (!grid.getMergedCells().length) throw new Error('merge not pasted');
  });
  await step('loading', () => grid.setLoading(true));
  await step('loading off', () => grid.setLoading(false));
  await step('resize column', () => grid.setColumnWidth('product', 220));
  await step('pin', () => grid.setColumnPinned('price', 'right'));
  await step('density', () => grid.setDensity('compact'));
  await step('flash', () => grid.flashCells({ rows: [grid.getNodeAt(0).id] }));
  await step('pivot', () =>
    grid.setPivot({
      rows: ['region'],
      columns: ['done'],
      values: [{ field: 'qty', aggregate: 'sum' }],
    }),
  );
  await step('pivot off', () => grid.setPivot(null));
  await step('filter builder', () => grid.openFilterBuilder());
  await step('close filter builder', () => grid.closeFilterBuilder());
  await step('row form', () => void grid.openRowForm(grid.getNodeAt(0).id));
  await step('close row form', () =>
    document
      .querySelector('.gn-row-form')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  );
  // the form's layout (fields per line, spans) goes in as custom properties through the CSSOM
  await step('row form with layout', () => {
    void grid.openRowForm(grid.getNodeAt(0).id, {
      layout: { columns: 3, groups: [{ title: 'Sales', fields: ['region', 'product'] }] },
    });
    const form = document.querySelector('.gn-row-form');
    if (!form?.querySelector('fieldset legend')) throw new Error('no group');
  });
  await step('close row form with layout', () =>
    document
      .querySelector('.gn-row-form')
      ?.dispatchEvent(new Event('cancel', { cancelable: true })),
  );
  await step('tooltip', async () => {
    const cell = host.querySelector('.gn-body .gn-cell[data-c="2"]');
    cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    cell.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 700));
  });
  await step('cell menu', () => grid.openMenu([{ id: 'a', label: 'One' }], { x: 40, y: 40 }));
  await step('close cell menu', () => grid.closeMenu());

  // a second grid: spreadsheet mode, merged cells, frozen panes, details and sparklines
  const host2 = document.createElement('div');
  host2.className = 'box';
  document.body.appendChild(host2);
  let sheet;
  await step('spreadsheet', () => {
    sheet = createGrid(host2, {
      columns: [
        { field: 'a', editable: true },
        { field: 'b', editable: true, type: 'number' },
        { field: 'trend', renderer: 'sparkline' },
        { field: 'score', renderer: 'rating' },
        { field: 'done', renderer: 'progress', type: 'number' },
      ],
      rowData: Array.from({ length: 50 }, (_, i) => ({
        id: i,
        a: `r${i}`,
        b: i,
        trend: [i % 5, (i * 3) % 7, i % 4, 5],
        score: i % 5,
        done: (i % 10) / 10,
      })),
      getRowId: (r) => r.id,
      spreadsheet: true,
      enableRangeSelection: true,
      detailRenderer: (p) => `Details of ${p.data.a}`,
    });
  });
  await step('merge', () => sheet.mergeCells({ startRow: 1, endRow: 2, startCol: 0, endCol: 1 }));
  await step('freeze', () => sheet.freezePanes({ rowIndex: 2, colIndex: 1 }));
  await step('detail', () => sheet.setDetailOpen(4, true));
  await step('formula', () => sheet.setValue(5, 'b', '=SUM(B1:B4)'));
  await step('list view', () =>
    sheet.setOptions({ listView: { renderer: (p) => `Card ${p.data.a}`, breakpoint: 99999 } }),
  );
  await step('list view off', () => sheet.setOptions({ listView: undefined }));
  // print() writes its table into a hidden frame, which shares this page's policy: its
  // stylesheet must apply there (a <style> element would be refused and leave it unstyled)
  await step('print', async () => {
    let printFrame = null;
    const append = document.body.appendChild;
    document.body.appendChild = function (node) {
      const out = append.call(this, node);
      if (node.tagName === 'IFRAME' && node.contentWindow) {
        printFrame = node;
        node.contentWindow.print = () => {}; // no print dialog in the test
      }
      return out;
    };
    try {
      void grid.print({ title: 'Orders' });
    } finally {
      document.body.appendChild = append;
    }
    if (!printFrame) throw new Error('no print frame');
    const doc = printFrame.contentDocument;
    const th = doc.querySelector('th');
    if (!th) throw new Error('nothing printed');
    const bg = doc.defaultView.getComputedStyle(th).backgroundColor;
    if (bg !== 'rgb(238, 238, 238)') throw new Error(`print frame unstyled (th ${bg})`);
    if (doc.querySelector('[style]')) throw new Error('print frame has a style attribute');
    printFrame.contentWindow.dispatchEvent(new Event('afterprint'));
  });
  window.cspDone = true;
})();
