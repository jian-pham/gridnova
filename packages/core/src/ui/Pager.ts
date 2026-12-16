import type { GridCore } from '../core/GridCore';
import { el } from './elements';

/**
 * The page bar under the grid (`pagination: true`):
 * rows per page · "1–100 of 5,000" · first / previous · page [n] of N · next / last.
 */
export class Pager<T> {
  readonly el: HTMLElement;
  private readonly sizeWrap: HTMLElement;
  private readonly size: HTMLSelectElement;
  private readonly range: HTMLElement;
  private readonly first: HTMLButtonElement;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly last: HTMLButtonElement;
  private readonly input: HTMLInputElement;
  private readonly of: HTMLElement;
  private sizesKey = '';

  constructor(private readonly g: GridCore<T>) {
    this.el = el('div', 'gn-pager');
    this.el.setAttribute('role', 'navigation');
    this.el.hidden = true;

    this.sizeWrap = el('label', 'gn-pager-size', this.el);
    const sizeLabel = el('span', 'gn-pager-label', this.sizeWrap);
    sizeLabel.dataset.text = 'pagerPageSize';
    this.size = el('select', 'gn-pager-select', this.sizeWrap) as HTMLSelectElement;
    this.size.addEventListener('change', () => g.view.setPageSize(Number(this.size.value)));

    el('span', 'gn-pager-grow', this.el);
    this.range = el('span', 'gn-pager-range', this.el);
    this.range.setAttribute('aria-live', 'polite');

    const nav = el('div', 'gn-pager-nav', this.el);
    const button = (cls: string, glyph: string, go: () => number) => {
      const b = el('button', `gn-pager-btn ${cls}`, nav) as HTMLButtonElement;
      b.type = 'button';
      b.textContent = glyph;
      b.addEventListener('click', () => g.view.setPage(go()));
      return b;
    };
    this.first = button('gn-pager-first', '«', () => 0);
    this.prev = button('gn-pager-prev', '‹', () => g.state.page - 1);
    const page = el('label', 'gn-pager-page', nav);
    el('span', 'gn-pager-label', page).dataset.text = 'pagerPage';
    this.input = el('input', 'gn-pager-input', page) as HTMLInputElement;
    this.input.type = 'number';
    this.input.min = '1';
    this.of = el('span', 'gn-pager-of', page);
    this.next = button('gn-pager-next', '›', () => g.state.page + 1);
    this.last = button('gn-pager-last', '»', () => g.view.pageCount() - 1);

    const goTo = () => {
      const n = Number(this.input.value);
      if (Number.isFinite(n) && n >= 1) g.view.setPage(n - 1);
      this.render(); // a value out of range snaps back
    };
    this.input.addEventListener('change', goTo);
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') goTo();
    });
  }

  render(): void {
    const { g } = this;
    const on = !!g.opts.pagination;
    this.el.hidden = !on;
    g.root.classList.toggle('gn-paged', on);
    if (!on) return;
    for (const node of this.el.querySelectorAll<HTMLElement>('[data-text]'))
      node.textContent = g.text(node.dataset.text as 'pagerPage');
    this.el.setAttribute('aria-label', g.text('pagerLabel'));
    this.label(this.first, 'pagerFirst');
    this.label(this.prev, 'pagerPrev');
    this.label(this.next, 'pagerNext');
    this.label(this.last, 'pagerLast');
    this.input.setAttribute('aria-label', g.text('pagerPage'));

    const { page, pageSize } = g.state;
    const count = g.view.pageCount();
    const total = g.pipeline.rows.length;
    const fmt = (n: number) => n.toLocaleString(g.opts.locale);

    const sizes = [...new Set([...(g.opts.pageSizes ?? DEFAULT_PAGE_SIZES), pageSize])].sort(
      (a, b) => a - b,
    );
    this.sizeWrap.hidden = g.opts.pageSizes?.length === 0;
    const key = sizes.join(',');
    if (key !== this.sizesKey) {
      this.sizesKey = key;
      this.size.replaceChildren(
        ...sizes.map((n) => {
          const o = document.createElement('option');
          o.value = String(n);
          o.textContent = fmt(n);
          return o;
        }),
      );
    }
    this.size.value = String(pageSize);

    this.range.textContent = total
      ? g.text('pagerRange', {
          from: fmt(page * pageSize + 1),
          to: fmt(Math.min(total, (page + 1) * pageSize)),
          total: fmt(total),
        })
      : g.text('pagerEmpty');
    this.input.max = String(count);
    this.input.value = String(page + 1);
    this.of.textContent = g.text('pagerOf', { count: fmt(count) });
    this.first.disabled = this.prev.disabled = page <= 0;
    this.next.disabled = this.last.disabled = page >= count - 1;
  }

  private label(
    b: HTMLButtonElement,
    key: 'pagerFirst' | 'pagerPrev' | 'pagerNext' | 'pagerLast',
  ): void {
    b.title = this.g.text(key);
    b.setAttribute('aria-label', b.title);
  }
}

export const DEFAULT_PAGE_SIZES = [20, 50, 100, 500];
