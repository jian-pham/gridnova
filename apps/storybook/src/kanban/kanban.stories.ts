import type { Meta, StoryObj } from '@storybook/html-vite';
import type { KanbanLane, KanbanOptions } from 'gridnova-planner';
import { controlsFor } from '../docs/controls';
import { mount, params } from '../support';

// The guide is board.mdx; these are the demos it shows.
const meta: Meta = { title: 'Kanban/Board' };
export default meta;

interface Task {
  id: number;
  title: string;
  status: string;
  team: string;
  owner?: string;
  priority: 'high' | 'normal' | 'low';
  points?: number;
  due?: Date;
  rank: number;
}

/** A sprint of a small team: tasks in four states, two teams. */
function sprint(): Task[] {
  const rows: Array<Omit<Task, 'rank'>> = [
    {
      id: 1,
      title: 'Shipment list screen',
      status: 'todo',
      team: 'Web',
      owner: 'An',
      priority: 'high',
      points: 5,
    },
    {
      id: 2,
      title: 'Freight rates import',
      status: 'todo',
      team: 'API',
      owner: 'Binh',
      priority: 'normal',
      points: 3,
    },
    { id: 3, title: 'Invoice PDF layout', status: 'todo', team: 'Web', priority: 'low', points: 2 },
    {
      id: 4,
      title: 'EDI message parser',
      status: 'doing',
      team: 'API',
      owner: 'Chi',
      priority: 'high',
      points: 8,
      due: new Date(2026, 2, 12),
    },
    {
      id: 5,
      title: 'Customer lookup',
      status: 'doing',
      team: 'Web',
      owner: 'Dung',
      priority: 'normal',
      points: 3,
    },
    {
      id: 6,
      title: 'Port codes table',
      status: 'doing',
      team: 'API',
      owner: 'Giang',
      priority: 'low',
      points: 1,
    },
    {
      id: 7,
      title: 'Login with SSO',
      status: 'review',
      team: 'Web',
      owner: 'Ha',
      priority: 'high',
      points: 5,
      due: new Date(2026, 2, 9),
    },
    {
      id: 8,
      title: 'Audit log',
      status: 'review',
      team: 'API',
      owner: 'Khoa',
      priority: 'normal',
      points: 3,
    },
    {
      id: 9,
      title: 'Project setup',
      status: 'done',
      team: 'Web',
      owner: 'An',
      priority: 'normal',
      points: 2,
    },
    {
      id: 10,
      title: 'Database schema',
      status: 'done',
      team: 'API',
      owner: 'Binh',
      priority: 'high',
      points: 5,
    },
  ];
  return rows.map((r, i) => ({ ...r, rank: i }));
}

const LANES: KanbanLane[] = [
  { id: 'todo', title: 'To do' },
  { id: 'doing', title: 'In progress', limit: 3 },
  { id: 'review', title: 'Review', limit: 2 },
  { id: 'done', title: 'Done' },
];

const base: Omit<KanbanOptions<Task>, 'data'> = {
  laneField: 'status',
  lanes: LANES,
  orderField: 'rank',
  fields: [
    { field: 'owner', label: 'Owner' },
    { field: 'points', label: 'Points' },
  ],
};

export const TryIt: StoryObj = {
  name: 'Try it',
  ...controlsFor('KanbanOptions', ['enforceLimits', 'draggable', 'label', 'height'], {
    args: { height: 460 },
  }),
  parameters: params(
    'Change the options in Controls. Drag a card, or focus one (Tab) and press Space, the arrow keys and Space again.',
    [{ enforceLimits: true }, { draggable: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.kanban<Task>({ ...base, ...args, data: sprint() });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'The lanes are the values of status in the rows, in the order they first appear. Every row is a card; its title field is the title.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.kanban<Task>({ data: sprint(), laneField: 'status', fields: ['owner'] });
    }),
};

export const Limits: StoryObj<{ enforceLimits: boolean }> = {
  name: 'Lanes and limits',
  args: { enforceLimits: false },
  argTypes: { enforceLimits: { control: 'boolean' } },
  parameters: params(
    'Lanes in a set order, with titles and work-in-progress limits: In progress takes 3, Review 2. Move a card into Review: its header turns red and reads 3 / 2. With enforceLimits the board refuses the move instead. Done starts collapsed; press its strip to open it.',
    [{ enforceLimits: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.kanban<Task>({
        ...base,
        lanes: LANES.map((l) => (l.id === 'done' ? { ...l, collapsed: true } : l)),
        enforceLimits: args.enforceLimits,
        data: sprint(),
      });
    }),
};

export const Swimlanes: StoryObj = {
  parameters: params(
    'swimlaneField puts each team in a row of lanes. A card dragged (or carried with ↑ / ↓) into another row changes its team too. Press a team to fold its row.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.kanban<Task>({ ...base, swimlaneField: 'team', data: sprint() }, { height: 560 });
    }),
};

export const Events: StoryObj = {
  parameters: params(
    'onCardMove can refuse a move: here a card without an owner cannot start (In progress). onCardClick runs on a click or Enter; onChange gets the rows after each move.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.kanban<Task>({
        ...base,
        data: sprint(),
        onCardMove: (m) => {
          if (m.to === 'doing' && !m.card.owner) {
            s.log(`refused: ${m.card.title} has no owner`);
            return false;
          }
          s.log(`move: ${m.card.title} ${m.from} → ${m.to} at ${m.index} (${m.source})`);
        },
        onCardClick: (card) => s.log(`click: ${card.title}`),
        onChange: (data) => s.log(`change: ${data.length} rows`),
      });
    }),
};

export const Filter: StoryObj = {
  name: 'Quick filter',
  parameters: params(
    'setFilter shows the cards whose title or fields hold the text. The counts in the headers stay those of every card, as the limits count them.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const input = document.createElement('input');
      input.type = 'search';
      input.placeholder = 'Filter cards';
      input.setAttribute('aria-label', 'Filter cards');
      bar.appendChild(input);
      const board = s.kanban<Task>({ ...base, data: sprint() });
      input.addEventListener('input', () => board.setFilter(input.value));
      s.button(bar, 'High priority', () => board.setFilter((r) => r.priority === 'high'));
      s.button(bar, 'All', () => {
        input.value = '';
        board.setFilter(null);
      });
    }),
};

export const CustomCards: StoryObj = {
  name: 'Custom cards',
  parameters: params(
    "cardRenderer draws the inside of each card from the row (an element; text is written as text). cardClass adds classes: here a coloured edge by priority. The card itself, its focus and its drag stay the board's.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.kanban<Task>({
        ...base,
        data: sprint(),
        cardClass: (r) => `sb-priority-${r.priority}`,
        cardRenderer: (r) => {
          const box = document.createElement('div');
          const title = document.createElement('div');
          title.className = 'gn-kanban-card-title';
          title.textContent = r.title;
          const meta = document.createElement('div');
          meta.className = 'gn-kanban-field';
          meta.textContent = [
            `#${r.id}`,
            r.priority,
            r.owner ?? 'nobody',
            `${r.points ?? 0} pt`,
          ].join(' · ');
          box.append(title, meta);
          return box;
        },
      });
    }),
};

export const WithGrid: StoryObj = {
  name: 'Beside a grid',
  parameters: params(
    'The board writes each move into the rows (status and rank), so a grid can show the same rows. Move a card: the grid follows. Change a status in the grid: the board follows (refresh).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = sprint();
      const grid = s.grid<Task>(
        {
          getRowId: (r) => r.id,
          columns: [
            { field: 'title', header: 'Task', width: 200 },
            {
              field: 'status',
              header: 'Status',
              width: 120,
              editable: true,
              options: LANES.map((l) => ({ value: l.id, label: l.title ?? String(l.id) })),
            },
            { field: 'rank', header: 'Rank', width: 80, type: 'number' },
            { field: 'owner', header: 'Owner', width: 100 },
          ],
          rowData: rows,
        },
        { height: 260 },
      );
      const board = s.kanban<Task>(
        { ...base, data: rows, onChange: () => grid.refreshCells() },
        { height: 360 },
      );
      grid.on('cellValueChanged', () => board.refresh());
    }),
};

export const Api: StoryObj = {
  name: 'From code',
  parameters: params(
    'addCard, moveCard and removeCard change the board from code; getLanes reads the counts. moveCard goes through onCardMove too.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      let next = 100;
      const bar = s.toolbar();
      const board = s.kanban<Task>({ ...base, data: sprint() });
      s.button(bar, 'Add a card to To do', () =>
        board.addCard(
          {
            id: next,
            title: `New task ${next++}`,
            status: 'todo',
            team: 'Web',
            priority: 'normal',
            rank: 0,
          },
          'todo',
          0,
        ),
      );
      s.button(bar, 'Move the first card to Done', () => {
        const first = board.getData()[0];
        if (first) board.moveCard(first.id, 'done', 0);
      });
      s.button(bar, 'Remove the last card', () => {
        const all = board.getData();
        if (all.length) board.removeCard(all[all.length - 1].id);
      });
      s.button(bar, 'Log the lanes', () =>
        s.log(
          board
            .getLanes()
            .map((l) => `${l.title}: ${l.count}`)
            .join(', '),
        ),
      );
    }),
};
