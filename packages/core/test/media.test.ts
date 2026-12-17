import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid } from '../src';
import {
  AVATAR_PALETTE,
  avatarColor,
  avatarRenderer,
  imageRenderer,
  initialsOf,
} from '../src/ui/renderers/media';

interface Row {
  id: number;
  name: string;
  photo: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(columns: ColumnDef<Row>[]) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns,
    rowData: [
      { id: 1, name: 'Ann Lee', photo: 'https://example.test/ann.png' },
      { id: 2, name: 'bob', photo: '' },
    ],
    getRowId: (r) => r.id,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const cell = (r: number) => host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell`)!;

describe('image renderer', () => {
  it('draws a lazy image that fits the row, nothing for a blank cell', () => {
    make([{ field: 'photo', header: 'Photo', renderer: imageRenderer({ width: 40, radius: 4 }) }]);
    const img = cell(0).querySelector<HTMLImageElement>('img.gn-image')!;
    expect(img.getAttribute('src')).toBe('https://example.test/ann.png');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.alt).toBe('Photo');
    expect(img.classList.contains('gn-image-cover')).toBe(true);
    const wrap = cell(0).querySelector<HTMLElement>('.gn-image-wrap')!;
    expect(wrap.style.getPropertyValue('--gn-image-width')).toBe('40px');
    expect(wrap.style.getPropertyValue('--gn-image-radius')).toBe('4px');
    expect(cell(1).querySelector('.gn-image-wrap')).toBeNull();
  });

  it('takes the alt text from a function and contain fit', () => {
    make([
      {
        field: 'photo',
        renderer: imageRenderer<Row>({ fit: 'contain', alt: (p) => `Photo of ${p.row.name}` }),
      },
    ]);
    const img = cell(0).querySelector<HTMLImageElement>('img')!;
    expect(img.alt).toBe('Photo of Ann Lee');
    expect(img.classList.contains('gn-image-contain')).toBe(true);
  });

  it('shows a fallback box when the image does not load', () => {
    make([{ field: 'photo', renderer: imageRenderer() }]);
    const img = cell(0).querySelector('img')!;
    img.dispatchEvent(new Event('error'));
    expect(cell(0).querySelector('img')).toBeNull();
    const box = cell(0).querySelector('.gn-image-fallback')!;
    expect(box.getAttribute('role')).toBe('img');
    expect(box.getAttribute('aria-label')).toBe('Image not available');
  });

  it('tries the fallback image first, then the box', () => {
    make([
      { field: 'photo', renderer: imageRenderer({ fallback: 'https://example.test/none.png' }) },
    ]);
    const img = cell(0).querySelector('img')!;
    img.dispatchEvent(new Event('error'));
    expect(img.getAttribute('src')).toBe('https://example.test/none.png');
    expect(img.isConnected).toBe(true);
    img.dispatchEvent(new Event('error'));
    expect(img.isConnected).toBe(false);
    expect(cell(0).querySelector('.gn-image-fallback')).not.toBeNull();
  });
});

describe('avatar renderer', () => {
  it('makes initials', () => {
    expect(initialsOf('Ann Lee')).toBe('AL');
    expect(initialsOf('bob')).toBe('B');
    expect(initialsOf('  Nguyễn Văn  Ánh ')).toBe('NÁ');
    expect(initialsOf('')).toBe('');
  });

  it('gives a name the same color every time, from the palette', () => {
    expect(avatarColor('Ann Lee')).toBe(avatarColor('ann lee '));
    expect(AVATAR_PALETTE).toContain(avatarColor('Ann Lee'));
    const colors = new Set(['Ann', 'Bob', 'Cid', 'Dan', 'Eve', 'Fay', 'Gus'].map(avatarColor));
    expect(colors.size).toBeGreaterThan(2);
  });

  it('shows initials on the name’s color with the name after them', () => {
    make([{ field: 'name', renderer: avatarRenderer() }]);
    const av = cell(1).querySelector<HTMLElement>('.gn-avatar')!;
    expect(av.querySelector('.gn-avatar-initials')!.textContent).toBe('B');
    expect(av.style.getPropertyValue('--gn-avatar-color')).toBe(avatarColor('bob'));
    expect(av.classList.contains('gn-avatar-circle')).toBe(true);
    expect(av.getAttribute('aria-hidden')).toBe('true'); // the name says it
    expect(cell(1).querySelector('.gn-avatar-name')!.textContent).toBe('bob');
    expect(av.querySelector('img')).toBeNull();
  });

  it('shows the picture once it loads, and the initials when it fails', () => {
    make([
      {
        field: 'name',
        renderer: avatarRenderer<Row>({
          src: (p) => p.row.photo || undefined,
          size: 32,
          shape: 'square',
          showName: false,
        }),
      },
    ]);
    const av = cell(0).querySelector<HTMLElement>('.gn-avatar')!;
    expect(av.getAttribute('role')).toBe('img');
    expect(av.getAttribute('aria-label')).toBe('Ann Lee');
    expect(av.classList.contains('gn-avatar-square')).toBe(true);
    expect(av.style.getPropertyValue('--gn-avatar-size')).toBe('32px');
    expect(cell(0).querySelector('.gn-avatar-name')).toBeNull();
    const img = av.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://example.test/ann.png');
    expect(av.classList.contains('gn-avatar-loaded')).toBe(false);
    img.dispatchEvent(new Event('load'));
    expect(av.classList.contains('gn-avatar-loaded')).toBe(true);
    img.dispatchEvent(new Event('error'));
    expect(av.querySelector('img')).toBeNull();
    expect(av.classList.contains('gn-avatar-loaded')).toBe(false);
    expect(av.querySelector('.gn-avatar-initials')!.textContent).toBe('AL');
  });

  it('reads name and picture from an object value', () => {
    const render = avatarRenderer();
    const out = render({
      value: { name: 'Cid Moe', avatar: 'https://example.test/c.png' },
      column: { def: {} },
    } as never)!;
    expect(out.querySelector('.gn-avatar-initials')!.textContent).toBe('CM');
    expect(out.querySelector('img')!.getAttribute('src')).toBe('https://example.test/c.png');
    expect(render({ value: null, column: { def: {} } } as never)).toBeNull();
  });
});
