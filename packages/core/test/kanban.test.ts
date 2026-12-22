// The Kanban board (gridnova/modules/kanban): lanes and swimlanes from rows, moves by pointer,
// keyboard and API written back into the rows, limits, collapse, filter, texts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKanban, type KanbanHandle, type KanbanMove, type KanbanOptions } from '../src';
import { createKanban as fromEntry } from '../src/modules/kanban';
import {
  derivedBands,
  fullIndex,
  givenBands,
  placeRow,
  sortByOrder,
} from '../src/features/kanban/board';
import { vi as viText } from '../src/locales/vi';

interface Task {
  id: number;
  title: string;
  status: string;
  team?: string;
  rank?: number;
  owner?: string;
  due?: Date;
}

const tasks = (): Task[] => [
  { id: 1, title: 'Write spec', status: 'todo', team: 'A', rank: 1, owner: 'An' },
  { id: 2, title: 'Draw screens', status: 'todo', team: 'B', rank: 0, owner: 'Binh' },
  { id: 3, title: 'Build API', status: 'doing', team: 'A', rank: 0, owner: 'Chi' },
  { id: 4, title: 'Test login', status: 'done', team: 'B', rank: 0 },
  { id: 5, title: 'Plan release', status: 'todo', team: 'A', rank: 2 },
];

let host: HTMLElement;
let board: KanbanHandle<Task> | undefined;

function make(options: Partial<KanbanOptions<Task>> = {}, data: Task[] = tasks()) {
  host = document.createElement('div');
  document.body.appendChild(host);
  board = createKanban<Task>(host, { data, laneField: 'status', ...options });
  return board;
}

afterEach(() => {
  board?.destroy();
  board = undefined;
  host?.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
});

const heads = () => [...host.querySelectorAll<HTMLElement>('.gn-kanban-head')];
/** The focusable part of each lane header: named by the title, described by the count. */
const toggles = () => [...host.querySelectorAll<HTMLElement>('.gn-kanban-toggle')];
const description = (el: Element) =>
  document.getElementById(el.getAttribute('aria-describedby')!)!.textContent;
const cells = () => [...host.querySelectorAll<HTMLElement>('.gn-kanban-cell')];
const cardsIn = (cell: HTMLElement) =>
  [...cell.querySelectorAll<HTMLElement>('.gn-kanban-card')].map(
    (c) => c.querySelector('.gn-kanban-card-title')?.textContent ?? c.textContent,
  );
const cellOf = (lane: string, swim = '') =>
  cells().find((c) => c.dataset.lane === lane && c.dataset.swim === swim)!;
const card = (id: number) => host.querySelector<HTMLElement>(`.gn-kanban-card[data-id="${id}"]`)!;
const live = () => host.querySelector('.gn-live')!.textContent!.trim();
const key = (target: Element, k: string, extra: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }),
  );
const focused = () => document.activeElement as HTMLElement;

function pointer(target: EventTarget, type: string, x: number, y: number, pointerType = 'mouse') {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  target.dispatchEvent(e);
  return e;
}

/** Makes `document.elementFromPoint` answer `el` (jsdom lays nothing out). */
function under(el: () => Element | null) {
  (document as { elementFromPoint?: unknown }).elementFromPoint = () => el();
}

/** Gives a card a box, so a drag can tell which half of it the pointer is in. */
function box(el: HTMLElement, top: number, height = 40) {
  el.getBoundingClientRect = () =>
    ({
      top,
      bottom: top + height,
      left: 0,
      right: 200,
      width: 200,
      height,
      x: 0,
      y: top,
    }) as DOMRect;
}

describe('the model', () => {
  it('derives bands from rows in order of appearance, keeping known ones', () => {
    const rows = [{ s: 'b' }, { s: 'a' }, { s: 'b' }, { s: null }, { s: '' }];
    expect(derivedBands(rows, 's').map((b) => b.key)).toEqual(['b', 'a']);
    const known = givenBands([{ id: 'z', title: 'Zed' }]);
    expect(derivedBands(rows, 's', known).map((b) => b.title)).toEqual(['Zed', 'b', 'a']);
  });

  it('sorts by an order field, stable, rows without a number last', () => {
    const rows = [{ o: 2 }, { o: undefined }, { o: '1' }, { o: 2, x: 1 }, { o: 0 }];
    expect(sortByOrder(rows, 'o')).toEqual([
      { o: 0 },
      { o: '1' },
      { o: 2 },
      { o: 2, x: 1 },
      { o: undefined },
    ]);
  });

  it('places a row among the rows of a cell', () => {
    const rows = ['a1', 'b1', 'a2', 'b2'];
    const inA = (r: string) => r.startsWith('a') || r === 'x';
    expect(placeRow(rows, 'x', inA, 0)).toEqual(['x', 'a1', 'b1', 'a2', 'b2']);
    expect(placeRow(rows, 'x', inA, 1)).toEqual(['a1', 'b1', 'x', 'a2', 'b2']);
    expect(placeRow(rows, 'x', inA, 9)).toEqual(['a1', 'b1', 'a2', 'x', 'b2']);
    expect(placeRow(['b1'], 'x', inA, 0)).toEqual(['b1', 'x']);
    // a row already in the list is moved, not copied
    expect(placeRow(['a1', 'a2', 'a3'], 'a1', inA, 2)).toEqual(['a2', 'a3', 'a1']);
  });

  it('maps a place among shown cards to a place among all', () => {
    const all = ['a', 'b', 'c', 'd'];
    expect(fullIndex(all, ['b', 'd'], 0)).toBe(1);
    expect(fullIndex(all, ['b', 'd'], 1)).toBe(3);
    expect(fullIndex(all, ['b', 'd'], 2)).toBe(4);
    expect(fullIndex(all, [], 0)).toBe(4);
  });
});

describe('createKanban', () => {
  it('is the same function from gridnova and gridnova/modules/kanban', () => {
    expect(fromEntry).toBe(createKanban);
  });

  it('draws a lane per value of laneField and a card per row, as text', () => {
    make({ fields: ['owner', { field: 'rank', label: 'Rank' }] }, [
      ...tasks(),
      { id: 6, title: '<b>bold</b>', status: 'doing' },
    ]);
    const root = host.querySelector<HTMLElement>('.gn-kanban')!;
    expect(root.getAttribute('role')).toBe('region');
    expect(root.getAttribute('aria-label')).toBe('Board');
    expect(heads().map((h) => h.querySelector('.gn-kanban-title')!.textContent)).toEqual([
      'todo',
      'doing',
      'done',
    ]);
    expect(cardsIn(cellOf('todo'))).toEqual(['Write spec', 'Draw screens', 'Plan release']);
    expect(cellOf('todo').getAttribute('role')).toBe('list');
    expect(card(1).getAttribute('role')).toBe('listitem');
    // data is never HTML
    expect(card(6).querySelector('b')).toBeNull();
    expect(card(6).textContent).toContain('<b>bold</b>');
    // fields: a value, a label and a value; empty values hide their line
    const lines = [...card(1).querySelectorAll('.gn-kanban-field')].map((l) => l.textContent);
    expect(lines).toEqual(['An', 'Rank1']);
    expect(card(4).querySelectorAll('.gn-kanban-field')).toHaveLength(1);
    // counts in the headers
    expect(heads()[0].querySelector('.gn-kanban-count')!.textContent).toBe('3');
    // named by what is seen (WCAG 2.5.3), the count as its description
    expect(toggles()[0].getAttribute('aria-label')).toBeNull();
    expect(toggles()[0].textContent).toBe('todo');
    expect(toggles()[0].getAttribute('role')).toBe('button');
    expect(description(toggles()[0])).toBe('3 cards');
  });

  it('takes lanes in the order given, with titles; cards of no lane are kept but not shown', () => {
    const b = make({
      lanes: [
        { id: 'done', title: 'Done' },
        { id: 'todo', title: 'To do' },
      ],
    });
    expect(
      heads().map(
        (h) =>
          h.querySelector('.gn-kanban-title')!.textContent! +
          h.querySelector('.gn-kanban-count')!.textContent,
      ),
    ).toEqual(['Done1', 'To do3']);
    expect(host.querySelectorAll('.gn-kanban-card')).toHaveLength(4);
    expect(b.getData().map((r) => r.id)).toEqual([4, 1, 2, 5, 3]);
  });

  it('sorts by orderField and numbers the cells a move changes again', () => {
    const changes: Task[][] = [];
    const b = make({ orderField: 'rank', onChange: (d) => changes.push(d) });
    expect(cardsIn(cellOf('todo'))).toEqual(['Draw screens', 'Write spec', 'Plan release']);
    expect(b.moveCard(5, 'doing', 0)).toBe(true);
    expect(cardsIn(cellOf('doing'))).toEqual(['Plan release', 'Build API']);
    const data = b.getData();
    const byId = (id: number) => data.find((r) => r.id === id)!;
    expect(byId(5)).toMatchObject({ status: 'doing', rank: 0 });
    expect(byId(3).rank).toBe(1);
    expect([byId(2).rank, byId(1).rank]).toEqual([0, 1]);
    expect(changes).toHaveLength(1);
    // lane by lane, each lane top to bottom
    expect(data.map((r) => r.id)).toEqual([2, 1, 5, 3, 4]);
  });

  it('reorders the rows themselves without an orderField', () => {
    const b = make();
    b.moveCard(5, 'todo', 0);
    expect(cardsIn(cellOf('todo'))).toEqual(['Plan release', 'Write spec', 'Draw screens']);
    expect(b.getData().map((r) => r.id)).toEqual([5, 1, 2, 3, 4]);
  });

  it('asks onCardMove first, and a false answer leaves the rows as they were', () => {
    const moves: KanbanMove<Task>[] = [];
    let allow = false;
    const onChange = vi.fn();
    const b = make({
      onCardMove: (m) => {
        moves.push({ ...m });
        return allow;
      },
      onChange,
    });
    expect(b.moveCard(1, 'done')).toBe(false);
    expect(moves[0]).toMatchObject({
      from: 'todo',
      to: 'done',
      index: 1,
      fromIndex: 0,
      source: 'api',
    });
    expect(moves[0].card.id).toBe(1);
    expect(b.getData().find((r) => r.id === 1)!.status).toBe('todo');
    expect(onChange).not.toHaveBeenCalled();
    allow = true;
    expect(b.moveCard(1, 'done')).toBe(true);
    expect(cardsIn(cellOf('done'))).toEqual(['Test login', 'Write spec']);
    expect(onChange).toHaveBeenCalledTimes(1);
    // unknown cards and lanes
    expect(b.moveCard(99, 'done')).toBe(false);
    expect(b.moveCard(1, 'nowhere')).toBe(false);
  });

  it('adds and removes cards, and keeps a lane whose last card left', () => {
    const onChange = vi.fn();
    const b = make({ onChange });
    b.addCard({ id: 7, title: 'New', status: '' }, 'review');
    expect(heads().map((h) => h.dataset.lane)).toEqual(['todo', 'doing', 'done', 'review']);
    b.addCard({ id: 8, title: 'First', status: 'todo' }, undefined, 0);
    expect(cardsIn(cellOf('todo'))[0]).toBe('First');
    expect(b.removeCard(4)).toBe(true);
    expect(b.removeCard(4)).toBe(false);
    // the done lane stays, empty
    expect(cellOf('done')).toBeTruthy();
    expect(cardsIn(cellOf('done'))).toEqual([]);
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('marks a lane over its work-in-progress limit', () => {
    const b = make({
      lanes: [{ id: 'todo', limit: 2 }, { id: 'doing', limit: 3 }, { id: 'done' }],
    });
    const [todo, doing] = heads();
    expect(todo.querySelector('.gn-kanban-count')!.textContent).toBe('3 / 2');
    expect(todo.classList.contains('gn-kanban-over')).toBe(true);
    expect(description(toggles()[0])).toBe('3 of 2 cards, over the limit');
    expect(description(toggles()[1])).toBe('1 of 3 cards');
    expect(doing.classList.contains('gn-kanban-over')).toBe(false);
    expect(b.getLanes()).toEqual([
      { id: 'todo', title: 'todo', limit: 2, count: 3, overLimit: true, collapsed: false },
      { id: 'doing', title: 'doing', limit: 3, count: 1, overLimit: false, collapsed: false },
      { id: 'done', title: 'done', count: 1, overLimit: false, collapsed: false },
    ]);
  });

  it('collapses lanes from options, the handle, a click and the keyboard', () => {
    const b = make({ lanes: [{ id: 'todo' }, { id: 'doing', collapsed: true }, { id: 'done' }] });
    const doing = () => toggles()[1];
    expect(heads()[1].classList.contains('gn-kanban-collapsed')).toBe(true);
    expect(doing().getAttribute('aria-expanded')).toBe('false');
    expect(cellOf('doing').querySelector('.gn-kanban-card')).toBeNull();
    expect(cellOf('doing').getAttribute('role')).toBeNull();
    // the strip shows the title and count, and a press on it opens the lane
    expect(cellOf('doing').querySelector('.gn-kanban-strip')!.textContent).toBe('doing1');
    cellOf('doing').click();
    expect(doing().getAttribute('aria-expanded')).toBe('true');
    b.toggleLane('doing');
    heads()[1].click();
    expect(doing().getAttribute('aria-expanded')).toBe('true');
    expect(cardsIn(cellOf('doing'))).toEqual(['Build API']);
    // a click on an open header's title does nothing; its chevron folds it
    doing().querySelector<HTMLElement>('.gn-kanban-title')!.click();
    expect(doing().getAttribute('aria-expanded')).toBe('true');
    doing().querySelector<HTMLElement>('.gn-kanban-fold')!.click();
    expect(doing().getAttribute('aria-expanded')).toBe('false');
    b.toggleLane('doing', false);
    doing().focus();
    key(doing(), 'Enter');
    expect(b.getLanes()[1].collapsed).toBe(true);
    expect(focused()).toBe(doing());
    key(doing(), ' ');
    expect(b.getLanes()[1].collapsed).toBe(false);
  });

  it('filters cards by text or function, counting every card in the headers', () => {
    const b = make({ fields: ['owner'] });
    b.setFilter('binh');
    expect(host.querySelectorAll('.gn-kanban-card')).toHaveLength(1);
    expect(heads()[0].querySelector('.gn-kanban-count')!.textContent).toBe('3');
    b.setFilter((r) => r.status === 'done');
    expect(cardsIn(cellOf('done'))).toEqual(['Test login']);
    expect(host.querySelectorAll('.gn-kanban-card')).toHaveLength(1);
    b.setFilter(null);
    expect(host.querySelectorAll('.gn-kanban-card')).toHaveLength(5);
  });

  it('draws cards with a renderer and classes, never as HTML', () => {
    const seen: unknown[] = [];
    make({
      cardRenderer: (row, ctx) => {
        seen.push(ctx);
        if (row.id === 1) {
          const b = document.createElement('strong');
          b.textContent = `#${row.id}`;
          return b;
        }
        return `<i>${row.title}</i>`;
      },
      cardClass: (row) => (row.id === 3 ? 'hot urgent' : undefined),
    });
    expect(card(1).querySelector('strong')!.textContent).toBe('#1');
    expect(card(2).querySelector('i')).toBeNull();
    expect(card(2).textContent).toBe('<i>Draw screens</i>');
    expect(card(3).classList.contains('hot')).toBe(true);
    expect(card(3).classList.contains('urgent')).toBe(true);
    expect(seen[0]).toEqual({ lane: 'todo', index: 0 });
  });

  it('formats dates, numbers and booleans in the locale', () => {
    make({ fields: ['due', 'rank', 'flag'], locale: 'de-DE' }, [
      {
        id: 1,
        title: 'A',
        status: 's',
        due: new Date(2026, 2, 5),
        rank: 1234.5,
        flag: true,
      } as Task,
    ]);
    const lines = [...card(1).querySelectorAll('.gn-kanban-field')].map((l) => l.textContent);
    expect(lines).toEqual([new Date(2026, 2, 5).toLocaleDateString('de-DE'), '1.234,5', 'Yes']);
  });

  it('takes theme classes, a height, a label and right to left', () => {
    const b = make({ theme: 'gn-theme-dark', height: 300, label: 'Sprint 4', rtl: true });
    const root = b.element;
    expect(root.classList.contains('gn-theme-dark')).toBe(true);
    expect(root.classList.contains('gn-rtl')).toBe(true);
    expect(root.dir).toBe('rtl');
    expect(root.style.height).toBe('300px');
    expect(root.getAttribute('aria-label')).toBe('Sprint 4');
    b.setOptions({ theme: undefined, rtl: false, height: '50vh' });
    expect(root.classList.contains('gn-theme-dark')).toBe(false);
    expect(root.dir).toBe('ltr');
    expect(root.style.height).toBe('50vh');
  });

  it('speaks the language of localeText', () => {
    make({ localeText: viText });
    expect(host.querySelector('.gn-kanban')!.getAttribute('aria-label')).toBe('Bảng');
    expect(description(toggles()[0])).toBe('3 thẻ');
    card(1).focus();
    key(card(1), ' ');
    expect(live()).toBe('Đã nhấc Write spec: todo, vị trí 1 trên 3.');
  });

  it('leaves the element as it was on destroy', () => {
    const b = make();
    b.destroy();
    expect(host.innerHTML).toBe('');
    board = undefined;
  });

  it('setData draws new rows and works lanes out again', () => {
    const b = make();
    b.setData([{ id: 9, title: 'Only', status: 'x' }]);
    expect(heads().map((h) => h.dataset.lane)).toEqual(['x']);
    expect(b.getData()).toHaveLength(1);
  });
});

describe('keyboard', () => {
  it('has one tab stop that the arrow keys move between cards and headers', () => {
    make();
    const stops = () => [...host.querySelectorAll('[tabindex="0"]')];
    expect(stops()).toEqual([card(1)]);
    card(1).focus();
    key(card(1), 'ArrowDown');
    expect(focused()).toBe(card(2));
    expect(stops()).toEqual([card(2)]);
    key(focused(), 'ArrowRight');
    expect(focused()).toBe(card(3));
    key(focused(), 'ArrowRight');
    expect(focused()).toBe(card(4));
    key(focused(), 'ArrowRight');
    expect(focused()).toBe(card(4));
    key(focused(), 'ArrowUp');
    expect(focused()).toBe(toggles()[2]);
    key(focused(), 'ArrowLeft');
    expect(focused()).toBe(toggles()[1]);
    key(focused(), 'ArrowDown');
    expect(focused()).toBe(card(3));
    key(focused(), 'ArrowLeft');
    key(focused(), 'End');
    expect(focused()).toBe(card(5));
    key(focused(), 'Home');
    expect(focused()).toBe(card(1));
  });

  it('picks a card up with Space, moves it with the arrows, drops it with Space', () => {
    const moves: KanbanMove<Task>[] = [];
    const b = make({ onCardMove: (m) => void moves.push(m) });
    card(1).focus();
    key(card(1), ' ');
    expect(card(1).classList.contains('gn-kanban-grabbed')).toBe(true);
    expect(live()).toBe('Picked up Write spec: todo, position 1 of 3.');
    key(focused(), 'ArrowRight');
    expect(card(1).parentElement).toBe(cellOf('doing'));
    expect(focused()).toBe(card(1));
    expect(live()).toBe('Write spec: doing, position 1 of 2.');
    key(focused(), 'ArrowDown');
    expect(live()).toBe('Write spec: doing, position 2 of 2.');
    // nothing changed yet
    expect(b.getData().find((r) => r.id === 1)!.status).toBe('todo');
    key(focused(), ' ');
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ from: 'todo', to: 'doing', index: 1, source: 'keyboard' });
    expect(b.getData().find((r) => r.id === 1)!.status).toBe('doing');
    expect(cardsIn(cellOf('doing'))).toEqual(['Build API', 'Write spec']);
    expect(live()).toBe('Dropped Write spec: doing, position 2 of 2.');
    expect(focused()).toBe(card(1));
    expect(card(1).classList.contains('gn-kanban-grabbed')).toBe(false);
  });

  it('puts the card back on Escape, and when the focus leaves', () => {
    const b = make();
    card(2).focus();
    key(card(2), ' ');
    key(focused(), 'ArrowRight');
    key(focused(), 'Escape');
    expect(card(2).parentElement).toBe(cellOf('todo'));
    expect(focused()).toBe(card(2));
    expect(live()).toBe('Move cancelled: Draw screens is back in todo.');
    key(card(2), ' ');
    key(focused(), 'ArrowRight');
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    expect(cardsIn(cellOf('todo'))).toContain('Draw screens');
    expect(b.getData().find((r) => r.id === 2)!.status).toBe('todo');
    outside.remove();
  });

  it('reorders within a lane, and dropping in place moves nothing', () => {
    const onCardMove = vi.fn();
    const b = make({ onCardMove });
    card(5).focus();
    key(card(5), ' ');
    key(focused(), 'ArrowUp');
    key(focused(), 'ArrowUp');
    key(focused(), 'Enter');
    expect(cardsIn(cellOf('todo'))).toEqual(['Plan release', 'Write spec', 'Draw screens']);
    expect(onCardMove).toHaveBeenCalledTimes(1);
    key(card(5), ' ');
    key(focused(), ' ');
    expect(onCardMove).toHaveBeenCalledTimes(1);
    expect(b.getData()[0].id).toBe(5);
  });

  it('follows what is seen right to left', () => {
    make({ rtl: true });
    card(3).focus();
    key(card(3), 'ArrowRight');
    expect(focused()).toBe(card(1));
    key(focused(), ' ');
    key(focused(), 'ArrowLeft');
    expect(card(1).parentElement).toBe(cellOf('doing'));
  });

  it('opens a card with Enter when onCardClick is given, as a click does', () => {
    const onCardClick = vi.fn();
    make({ onCardClick });
    card(3).focus();
    key(card(3), 'Enter');
    expect(onCardClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 3 }),
      expect.any(KeyboardEvent),
    );
    expect(card(3).classList.contains('gn-kanban-grabbed')).toBe(false);
    card(4).click();
    expect(onCardClick).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 4 }),
      expect.any(MouseEvent),
    );
    expect(focused()).toBe(card(4));
  });

  it('refuses a lane at its limit with enforceLimits, and says so', () => {
    const b = make({
      lanes: [{ id: 'todo' }, { id: 'doing', limit: 1 }, { id: 'done' }],
      enforceLimits: true,
    });
    card(1).focus();
    key(card(1), ' ');
    key(focused(), 'ArrowRight');
    expect(live()).toBe('doing is full: at most 1 cards.');
    expect(card(1).parentElement).toBe(cellOf('todo'));
    key(focused(), 'Escape');
    // moveCard is the app's own: not refused
    expect(b.moveCard(1, 'doing')).toBe(true);
  });

  it('skips collapsed lanes while carrying, and cannot move fixed cards', () => {
    const b = make({
      lanes: [{ id: 'todo' }, { id: 'doing', collapsed: true }, { id: 'done' }],
      canMove: (r) => r.id !== 2,
    });
    card(1).focus();
    key(card(1), ' ');
    key(focused(), 'ArrowRight');
    expect(card(1).parentElement).toBe(cellOf('done'));
    key(focused(), ' ');
    expect(b.getData().find((r) => r.id === 1)!.status).toBe('done');
    card(2).focus();
    key(card(2), ' ');
    expect(card(2).classList.contains('gn-kanban-grabbed')).toBe(false);
    expect(card(2).getAttribute('aria-describedby')).toBeNull();
    expect(card(1).getAttribute('aria-describedby')).toBe(
      host.querySelector('.gn-kanban > .gn-kanban-sr')!.id,
    );
  });

  it('does nothing with draggable: false', () => {
    make({ draggable: false });
    card(1).focus();
    key(card(1), ' ');
    expect(card(1).classList.contains('gn-kanban-grabbed')).toBe(false);
  });
});

describe('swimlanes', () => {
  it('draws a row of lanes per swimlane, collapsible', () => {
    const b = make({
      swimlaneField: 'team',
      swimlanes: [{ id: 'A', title: 'Team A' }, { id: 'B' }],
    });
    const swims = () => [...host.querySelectorAll<HTMLElement>('.gn-kanban-swim')];
    expect(swims().map((s) => s.dataset.swim)).toEqual(['A', 'B']);
    expect(cardsIn(cellOf('todo', 'A'))).toEqual(['Write spec', 'Plan release']);
    expect(cardsIn(cellOf('todo', 'B'))).toEqual(['Draw screens']);
    expect(cellOf('todo', 'A').getAttribute('aria-label')).toBe('todo, Team A');
    const fold = swims()[0].querySelector<HTMLButtonElement>('.gn-kanban-swim-fold')!;
    expect(fold.getAttribute('aria-label')).toBeNull();
    expect(fold.textContent).toBe('Team A');
    expect(description(fold)).toBe('3 cards');
    fold.click();
    expect(swims()[0].classList.contains('gn-kanban-collapsed')).toBe(true);
    expect(cellOf('todo', 'A')).toBeUndefined();
    b.toggleSwimlane('A');
    expect(cellOf('todo', 'A')).toBeTruthy();
  });

  it('moves a card across swimlanes from the keyboard, writing both fields', () => {
    const moves: KanbanMove<Task>[] = [];
    const b = make({ swimlaneField: 'team', onCardMove: (m) => void moves.push(m) });
    card(5).focus();
    key(card(5), ' ');
    key(focused(), 'ArrowDown');
    expect(card(5).parentElement).toBe(cellOf('todo', 'B'));
    key(focused(), 'ArrowRight');
    key(focused(), ' ');
    expect(b.getData().find((r) => r.id === 5)).toMatchObject({ status: 'doing', team: 'B' });
    expect(moves[0]).toMatchObject({
      fromSwimlane: 'A',
      toSwimlane: 'B',
      from: 'todo',
      to: 'doing',
    });
    expect(live()).toBe('Dropped Plan release: doing, B, position 1 of 1.');
  });

  it('puts rows without a swimlane value in a swimlane of their own, last', () => {
    make({ swimlaneField: 'team' }, [...tasks(), { id: 6, title: 'Loose', status: 'todo' }]);
    const swims = [...host.querySelectorAll<HTMLElement>('.gn-kanban-swim')];
    expect(swims.map((s) => s.dataset.swim)).toEqual(['A', 'B', '']);
    expect(swims[2].querySelector('.gn-kanban-swim-fold')!.textContent).toContain('(blank)');
  });

  it('moveCard takes a swimlane', () => {
    const b = make({ swimlaneField: 'team' });
    expect(b.moveCard(1, 'done', 0, 'B')).toBe(true);
    expect(cardsIn(cellOf('done', 'B'))).toEqual(['Write spec', 'Test login']);
    expect(b.moveCard(1, 'done', 0, 'C')).toBe(false);
  });
});

describe('dragging', () => {
  it('drags a card to another lane, before the card under the pointer', () => {
    const moves: KanbanMove<Task>[] = [];
    const onCardClick = vi.fn();
    const b = make({ onCardMove: (m) => void moves.push(m), onCardClick });
    const target = cellOf('done');
    under(() => target);
    box(card(4), 100);
    const down = pointer(card(1), 'pointerdown', 10, 10);
    expect(down.defaultPrevented).toBe(true);
    pointer(document, 'pointermove', 12, 11);
    // under the threshold: no drag yet
    expect(host.querySelector('.gn-kanban-ghost')).toBeNull();
    pointer(document, 'pointermove', 40, 90);
    expect(host.querySelector('.gn-kanban-ghost')).not.toBeNull();
    expect(host.querySelector('.gn-kanban-ghost')!.getAttribute('aria-hidden')).toBe('true');
    expect(card(1).classList.contains('gn-kanban-source')).toBe(true);
    const slot = host.querySelector('.gn-kanban-placeholder')!;
    expect(slot.parentElement).toBe(target);
    expect(slot.nextElementSibling).toBe(card(4));
    pointer(document, 'pointerup', 40, 90);
    card(1).click(); // the click that ends a drag is not a click on the card
    expect(onCardClick).not.toHaveBeenCalled();
    expect(host.querySelector('.gn-kanban-ghost, .gn-kanban-placeholder')).toBeNull();
    expect(moves[0]).toMatchObject({ from: 'todo', to: 'done', index: 0, source: 'pointer' });
    expect(cardsIn(cellOf('done'))).toEqual(['Write spec', 'Test login']);
    expect(b.getData().find((r) => r.id === 1)!.status).toBe('done');
    expect(live()).toBe('Dropped Write spec: done, position 1 of 2.');
  });

  it('drops after the last card below the middle of every card', () => {
    make();
    under(() => cellOf('done'));
    box(card(4), 0);
    pointer(card(1), 'pointerdown', 10, 10);
    pointer(document, 'pointermove', 40, 300);
    pointer(document, 'pointerup', 40, 300);
    expect(cardsIn(cellOf('done'))).toEqual(['Test login', 'Write spec']);
  });

  it('cancels with Escape, leaving everything as it was', () => {
    const onCardMove = vi.fn();
    make({ onCardMove });
    under(() => cellOf('done'));
    pointer(card(1), 'pointerdown', 10, 10);
    pointer(document, 'pointermove', 40, 90);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    pointer(document, 'pointerup', 40, 90);
    expect(onCardMove).not.toHaveBeenCalled();
    expect(cardsIn(cellOf('todo'))).toEqual(['Write spec', 'Draw screens', 'Plan release']);
    expect(host.querySelector('.gn-kanban-ghost')).toBeNull();
    expect(live()).toBe('Move cancelled: Write spec is back in todo.');
  });

  it('marks a full lane and does not drop there with enforceLimits', () => {
    const onCardMove = vi.fn();
    make({
      lanes: [{ id: 'todo' }, { id: 'doing' }, { id: 'done', limit: 1 }],
      enforceLimits: true,
      onCardMove,
    });
    const target = cellOf('done');
    under(() => target);
    pointer(card(1), 'pointerdown', 10, 10);
    pointer(document, 'pointermove', 40, 90);
    expect(target.classList.contains('gn-kanban-refuse')).toBe(true);
    expect(host.querySelector('.gn-kanban-placeholder')).toBeNull();
    pointer(document, 'pointerup', 40, 90);
    expect(onCardMove).not.toHaveBeenCalled();
    expect(cellOf('done').classList.contains('gn-kanban-refuse')).toBe(false);
  });

  it('picks a card up on touch after a long press, and lets a swipe scroll', () => {
    vi.useFakeTimers();
    make();
    under(() => cellOf('doing'));
    // a swipe: moves before the hold ends
    pointer(card(1), 'pointerdown', 10, 10, 'touch');
    pointer(document, 'pointermove', 10, 40, 'touch');
    vi.advanceTimersByTime(500);
    expect(host.querySelector('.gn-kanban-ghost')).toBeNull();
    pointer(document, 'pointerup', 10, 40, 'touch');
    // a long press
    pointer(card(1), 'pointerdown', 10, 10, 'touch');
    vi.advanceTimersByTime(400);
    expect(host.querySelector('.gn-kanban-ghost')).not.toBeNull();
    pointer(document, 'pointermove', 300, 40, 'touch');
    pointer(document, 'pointerup', 300, 40, 'touch');
    expect(cardsIn(cellOf('doing'))).toEqual(['Build API', 'Write spec']);
  });

  it('leaves buttons inside a card alone', () => {
    make({
      cardRenderer: (row) => {
        const b = document.createElement('button');
        b.textContent = row.title;
        return b;
      },
    });
    under(() => cellOf('done'));
    const down = pointer(card(1).querySelector('button')!, 'pointerdown', 10, 10);
    expect(down.defaultPrevented).toBe(false);
    pointer(document, 'pointermove', 40, 90);
    expect(host.querySelector('.gn-kanban-ghost')).toBeNull();
  });
});

describe('review fixes', () => {
  it('leaves keys alone in a control inside a card', () => {
    const clicked = vi.fn();
    make({
      cardRenderer: (row) => {
        const b = document.createElement('button');
        b.textContent = row.title;
        b.addEventListener('click', clicked);
        return b;
      },
    });
    const button = card(1).querySelector('button')!;
    button.focus();
    expect(key(button, ' ')).toBe(true);
    expect(key(button, 'Enter')).toBe(true);
    expect(card(1).classList.contains('gn-kanban-grabbed')).toBe(false);
    expect(host.querySelector('.gn-kanban-carrying')).toBeNull();
    expect(key(button, 'ArrowRight')).toBe(true);
    expect(focused()).toBe(button);
  });

  it('toggles a lane when its header button itself is activated (assistive tech click)', () => {
    const b = make();
    toggles()[0].click();
    expect(b.getLanes()[0].collapsed).toBe(true);
    toggles()[0].click();
    expect(b.getLanes()[0].collapsed).toBe(false);
  });

  it('keeps lanes the user opened open when cards change', () => {
    const b = make({
      lanes: [{ id: 'todo', collapsed: true }, { id: 'doing' }, { id: 'done' }],
      swimlaneField: 'team',
      swimlanes: [{ id: 'A', collapsed: true }, { id: 'B' }],
    });
    b.toggleLane('todo', false);
    b.toggleSwimlane('A', false);
    b.addCard({ id: 9, title: 'New', status: 'doing', team: 'A' });
    b.refresh();
    b.setData(tasks());
    b.setOptions({ theme: 'gn-theme-dark' });
    expect(b.getLanes()[0].collapsed).toBe(false);
    expect(cellOf('todo', 'A')).toBeTruthy();
    // giving the lanes again applies their collapsed state again
    b.setOptions({ lanes: [{ id: 'todo', collapsed: true }, { id: 'doing' }] });
    expect(b.getLanes()[0].collapsed).toBe(true);
  });

  it('keeps the focus on a swimlane button that was pressed', () => {
    make({ swimlaneField: 'team' });
    const fold = () =>
      host.querySelector<HTMLElement>('.gn-kanban-swim[data-swim="A"] .gn-kanban-swim-fold')!;
    fold().focus();
    fold().click();
    expect(focused()).toBe(fold());
    expect(fold().getAttribute('aria-expanded')).toBe('false');
  });
});
