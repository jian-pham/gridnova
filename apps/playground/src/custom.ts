/**
 * "Custom cells" demo: badges, icons inside cells, embedded HTML, merged cells,
 * and the grid's own icons swapped for any icon set.
 */
import type { ColumnDef, GridOptions } from 'gridnova';
import {
  ArrowUp,
  Check,
  ChevronRight,
  Crown,
  Headphones,
  Inbox,
  Keyboard,
  Laptop,
  MapPin,
  Minus,
  Monitor,
  Mouse,
  Smartphone,
  Tablet,
  createElement,
  type IconNode,
} from 'lucide';

type Row = Record<string, any>;

// ------------------------------------------------------------------ icon sets

/** lucide here, but any source works: SVG strings, SVG elements, icon-font HTML, or a function. */
const lucide = (icon: IconNode, size = 14): SVGElement =>
  createElement(icon, { width: size, height: size, 'stroke-width': 2.2 });

export const iconSets: Record<string, GridOptions['icons'] | undefined> = {
  'Built-in': undefined,
  // SVG elements: drawn as masks, so they take the theme's colors
  Lucide: {
    sort: lucide(ArrowUp),
    toggle: lucide(ChevronRight),
    check: lucide(Check),
    indeterminate: lucide(Minus),
    empty: lucide(Inbox, 32),
  },
  // any HTML (an icon font, a licensed set, an <img>): put in the DOM as is
  'Emoji (HTML)': {
    sort: '<span>🔼</span>',
    sortDesc: '<span>🔽</span>',
    toggle: '<span style="font-size:10px">▶</span>',
    check: '<span style="font-size:10px;color:#fff">✔</span>',
    empty: '<span>📭</span>',
  },
  // a plain SVG string, e.g. copied from a designer's file
  'Plain SVG': {
    sort: '<svg viewBox="0 0 24 24" fill="black"><path d="M12 4l7 9h-5v7h-4v-7H5z"/></svg>',
    toggle: '<svg viewBox="0 0 24 24" fill="black"><path d="M8 5l9 7-9 7z"/></svg>',
  },
};

// ------------------------------------------------------------------ data

const products: Record<string, IconNode> = {
  Laptop,
  Phone: Smartphone,
  Tablet,
  Monitor,
  Keyboard,
  Mouse,
  Headset: Headphones,
};
const regions = ['North', 'South', 'East', 'West'];
const statuses = ['new', 'paid', 'shipped', 'cancelled'];

export function makeRows(n = 400): Row[] {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const names = Object.keys(products);
  const rows = Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    region: regions[Math.floor(rnd() * 4)],
    city: `City ${1 + Math.floor(rnd() * 3)}`,
    product: names[Math.floor(rnd() * names.length)],
    owner: ['An', 'Bình', 'Chi', 'Dũng', 'Hà'][Math.floor(rnd() * 5)],
    progress: Math.round(rnd() * 100),
    status: statuses[Math.floor(rnd() * 4)],
    vip: rnd() > 0.75,
  }));
  // sorted by region and city, so the merged columns show runs
  return rows.sort((a, b) => a.region.localeCompare(b.region) || a.city.localeCompare(b.city));
}

// ------------------------------------------------------------------ columns

/** Escape values before putting them in { html }: the grid does not sanitize it. */
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const customColumns: ColumnDef<Row>[] = [
  // merged cells: neighbouring rows with the same value become one cell
  {
    field: 'region',
    header: 'Region',
    width: 130,
    merge: true,
    renderer: (p) => {
      const wrap = document.createElement('span');
      wrap.className = 'pg-with-icon';
      wrap.append(lucide(MapPin), String(p.value));
      return wrap;
    },
  },
  // custom rule: merge the city only inside the same region
  {
    field: 'city',
    header: 'City',
    width: 110,
    merge: (a, b) => a.region === b.region && a.city === b.city,
  },
  // an icon inside the cell (a DOM node from any icon library)
  {
    field: 'product',
    header: 'Product',
    width: 150,
    renderer: (p) => {
      const wrap = document.createElement('span');
      wrap.className = 'pg-with-icon';
      wrap.append(lucide(products[String(p.value)] ?? Inbox), String(p.value));
      return wrap;
    },
  },
  // an avatar built from HTML
  {
    field: 'owner',
    header: 'Owner',
    width: 140,
    renderer: (p) => ({
      html: `<span class="pg-avatar">${esc(String(p.value)[0])}</span>${esc(p.value)}`,
    }),
  },
  // a progress bar: any HTML and CSS you like
  {
    field: 'progress',
    header: 'Progress',
    // inline styles on the cell element: here a CSS variable the progress bar reads
    cellStyle: (p) => ({
      '--bar': Number(p.value) >= 80 ? '#16a34a' : Number(p.value) < 30 ? '#e11d48' : '',
    }),
    width: 170,
    type: 'number',
    align: 'left',
    renderer: (p) => ({
      html: `<span class="pg-progress"><span style="width:${Number(p.value)}%"></span></span><span class="pg-progress-text">${Number(p.value)}%</span>`,
    }),
  },
  // badges
  {
    field: 'status',
    header: 'Status',
    width: 130,
    type: 'select',
    options: statuses.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })),
    renderer: (p) => ({
      html: `<span class="pg-badge pg-badge-${esc(p.value)}">${esc(p.value)}</span>`,
    }),
  },
  {
    field: 'vip',
    header: 'VIP',
    width: 80,
    type: 'boolean',
    align: 'center',
    renderer: (p) => {
      if (!p.value) return '';
      const wrap = document.createElement('span');
      wrap.className = 'pg-crown';
      wrap.append(lucide(Crown, 16));
      return wrap;
    },
  },
  // header content can be custom too
  {
    colId: 'actions',
    header: 'Actions',
    flex: 1,
    minWidth: 160,
    editable: false,
    sortable: false,
    filter: false,
    headerRenderer: () => ({ html: '<span class="pg-badge">⚡ Actions</span>' }),
    renderer: (p) => ({
      html: `<button class="pg-link" data-row="${esc(p.node.id)}">Open #${esc(p.node.data.id)}</button>`,
    }),
  },
];
