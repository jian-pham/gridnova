import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, TimelineOptions } from 'gridnova';
import { mount, params } from '../support';

// The guide is timeline.mdx; these are the demos it shows.
const meta: Meta = { title: 'Gantt/Timeline column' };
export default meta;

interface Task {
  id: number;
  name: string;
  owner?: string;
  start?: string;
  end?: string;
  done?: number;
  children?: Task[];
}

/** A small project plan in March and April 2026: phases with tasks, and a milestone each. */
function projectPlan(): Task[] {
  return [
    {
      id: 1,
      name: 'Design',
      children: [
        {
          id: 2,
          name: 'Requirements',
          owner: 'An',
          start: '2026-03-02',
          end: '2026-03-06',
          done: 100,
        },
        { id: 3, name: 'Schema', owner: 'Binh', start: '2026-03-05', end: '2026-03-12', done: 80 },
        { id: 4, name: 'Screens', owner: 'Chi', start: '2026-03-09', end: '2026-03-18', done: 40 },
        { id: 5, name: 'Design signed off', start: '2026-03-19' },
      ],
    },
    {
      id: 6,
      name: 'Build',
      children: [
        { id: 7, name: 'Backend', owner: 'Dung', start: '2026-03-16', end: '2026-04-03', done: 20 },
        {
          id: 8,
          name: 'Frontend',
          owner: 'Giang',
          start: '2026-03-23',
          end: '2026-04-10',
          done: 10,
        },
        { id: 9, name: 'Reports', owner: 'Ha', start: '2026-04-01', end: '2026-04-09', done: 0 },
      ],
    },
    {
      id: 10,
      name: 'Release',
      children: [
        { id: 11, name: 'Testing', owner: 'Khoa', start: '2026-04-08', end: '2026-04-17', done: 0 },
        { id: 12, name: 'Go live', start: '2026-04-20' },
      ],
    },
  ];
}

/** The task columns beside the timeline: name (the tree), owner, start, end, done. */
function taskColumns(hideDates = false): ColumnDef<Task>[] {
  return [
    { field: 'name', header: 'Task', width: 180, tree: true, pinned: 'left' },
    { field: 'owner', header: 'Owner', width: 80 },
    {
      field: 'start',
      header: 'Start',
      width: 110,
      type: 'date',
      editable: true,
      hidden: hideDates,
    },
    { field: 'end', header: 'End', width: 110, type: 'date', editable: true, hidden: hideDates },
    {
      field: 'done',
      header: 'Done %',
      width: 80,
      type: 'number',
      editable: true,
      hidden: hideDates,
    },
  ];
}

function timeline(
  options: Partial<TimelineOptions<Task>> = {},
  extra: Partial<ColumnDef<Task>> = {},
): ColumnDef<Task> {
  return {
    colId: 'plan',
    header: 'Plan',
    renderer: 'timeline',
    flex: 1,
    minWidth: 360,
    sortable: false,
    filter: false,
    timeline: { start: 'start', end: 'end', progress: 'done', label: 'name', ...options },
    ...extra,
  };
}

const base = {
  getRowId: (r: Task) => r.id,
  treeData: { defaultExpanded: true },
  locale: 'en-US',
};

export const Basic: StoryObj = {
  parameters: params(
    'Each task is a bar from its start to its end; the darker part is the share done. Phases are summary bars over their tasks, and rows without an end are milestones (diamonds). Drag a bar to move it, or its ends to change a date.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Task>({ ...base, columns: [...taskColumns(), timeline()], rowData: projectPlan() });
    }),
};

export const Dragging: StoryObj = {
  parameters: params(
    'Dragging writes the start and end through their columns: the edit is tracked, undoable and fires cellValueChanged for each column. Escape during a drag leaves the dates as they were. The date columns are hidden here; they still have to be there and editable.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Task>({
        ...base,
        columns: [...taskColumns(true), timeline()],
        rowData: projectPlan(),
        statusColumn: true,
      });
      grid.on('cellValueChanged', (e) =>
        s.log(`${String(e.colId)}: ${String(e.oldValue)} → ${String(e.newValue)}`),
      );
      s.button(bar, 'Undo', () => grid.undo());
      s.button(bar, 'Redo', () => grid.redo());
    }),
};

const ZOOM: Record<string, Partial<TimelineOptions<Task>>> = {
  Days: { from: '2026-03-01', to: '2026-03-21', scale: 'day' },
  Weeks: { from: '2026-03-01', to: '2026-04-30', scale: 'week' },
  Months: { from: '2026-01-01', to: '2026-06-30', scale: 'month' },
  Fit: {},
};

export const Zoom: StoryObj<{ zoom: keyof typeof ZOOM }> = {
  args: { zoom: 'Weeks' },
  argTypes: { zoom: { control: 'inline-radio', options: Object.keys(ZOOM) } },
  parameters: params(
    "The axis runs from `from` to `to` across the whole column, so the range is the zoom. `scale` picks the header's lower row: days, weeks (from Monday) or months. Fit leaves both out: the range follows the rows, a day either side.",
    [{ zoom: 'Days' }, { zoom: 'Months' }, { zoom: 'Fit' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Task>({
        ...base,
        columns: [...taskColumns(true), timeline(ZOOM[args.zoom])],
        rowData: projectPlan(),
      });
      for (const name of Object.keys(ZOOM))
        s.button(bar, name, () => grid.setColumns([...taskColumns(true), timeline(ZOOM[name])]));
    }),
};

const OWNER_COLORS: Record<string, string> = {
  An: '#2563eb',
  Binh: '#7c3aed',
  Chi: '#db2777',
  Dung: '#ea580c',
  Giang: '#16a34a',
  Ha: '#0891b2',
  Khoa: '#ca8a04',
};

export const ColorsAndLabels: StoryObj = {
  name: 'Colors and labels',
  parameters: params(
    'color and label take a function of the row: here each owner has a colour, and the label adds the owner to the task name. --gn-timeline-color sets the colour from CSS.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Task>({
        ...base,
        columns: [
          ...taskColumns(true),
          timeline({
            color: (r) => (r.owner ? OWNER_COLORS[r.owner] : undefined),
            label: (r) => (r.owner ? `${r.name} · ${r.owner}` : r.name),
          }),
        ],
        rowData: projectPlan(),
      });
    }),
};

export const ReadOnly: StoryObj = {
  name: 'Read-only',
  parameters: params(
    'draggable: false keeps the bars where they are (editable: false on the timeline column does too). today: false hides the line at the start of today.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Task>({
        ...base,
        columns: [...taskColumns(), timeline({ draggable: false, today: false })],
        rowData: projectPlan(),
      });
    }),
};

export const FlatList: StoryObj = {
  name: 'Without tree data',
  parameters: params(
    'The timeline does not need tree data: any rows with a start (and an end) get bars. Here a flat list of shipments, sorted by their start.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = Array.from({ length: 40 }, (_, i) => {
        const start = new Date(2026, 2, 1 + ((i * 3) % 40));
        const end = new Date(start.getTime() + (2 + (i % 6)) * 86_400_000);
        const iso = (d: Date) => d.toISOString().slice(0, 10);
        return { id: i + 1, name: `Shipment ${1001 + i}`, start: iso(start), end: iso(end) };
      });
      s.grid<Task>({
        getRowId: (r) => r.id,
        locale: 'en-US',
        columns: [
          { field: 'name', header: 'Shipment', width: 150 },
          { field: 'start', header: 'ETD', width: 110, type: 'date', editable: true },
          { field: 'end', header: 'ETA', width: 110, type: 'date', editable: true },
          timeline({ progress: undefined, label: undefined }),
        ],
        rowData: rows,
        initialState: { sort: [{ colId: 'start', dir: 'asc' }] },
      });
    }),
};
