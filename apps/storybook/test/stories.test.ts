/**
 * Smoke test: every story renders a grid without throwing, and tears it down on cleanup.
 * It calls each story's render with its args, as Storybook does, in jsdom: once with its
 * default args and once for each of its `parameters.variants` (the modes the defaults do not
 * show), plus the toolbar's language and direction.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanupStory, gridSource, mountedCount, type StoryCtx } from '../src/support';

type Render = (args: Record<string, unknown>, ctx: StoryCtx) => unknown;
interface StoryLike {
  args?: Record<string, unknown>;
  parameters?: StoryCtx['parameters'] & { variants?: Array<Record<string, unknown>> };
  render?: Render;
}
interface StoryModule {
  default: { title: string; args?: Record<string, unknown>; render?: Render };
  [name: string]: unknown;
}

const modules = import.meta.glob<StoryModule>('../src/**/*.stories.ts', { eager: true });

const stories = Object.entries(modules).flatMap(([file, mod]) =>
  Object.entries(mod)
    .filter(([name]) => name !== 'default' && name !== '__namedExportsOrder')
    .map(([name, story]) => ({
      file,
      title: mod.default.title,
      name,
      story: story as StoryLike,
      meta: mod.default,
    })),
);

const GLOBALS = { gridTheme: '' };

const cases = stories.flatMap((c) => {
  const base = { ...c.meta.args, ...c.story.args };
  return [
    { ...c, label: `${c.title} / ${c.name}`, args: base, globals: GLOBALS },
    ...(c.story.parameters?.variants ?? []).map((v) => ({
      ...c,
      label: `${c.title} / ${c.name} ${JSON.stringify(v)}`,
      args: { ...base, ...v },
      globals: GLOBALS,
    })),
    {
      ...c,
      label: `${c.title} / ${c.name} in Vietnamese, right to left, dark`,
      args: base,
      globals: { gridTheme: 'gn-theme-dark', gridLocale: 'vi', gridDir: 'rtl' },
    },
  ];
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('stories', () => {
  it('finds the story files', () => {
    expect(Object.keys(modules).length).toBeGreaterThanOrEqual(5);
    expect(stories.length).toBeGreaterThanOrEqual(12);
  });

  it.each(cases.map((c) => [c.label, c] as const))('%s renders', async (_label, c) => {
    const render = c.story.render ?? c.meta.render;
    expect(render, 'story has a render function').toBeTypeOf('function');
    const canvasElement = document.createElement('div');
    document.body.appendChild(canvasElement);
    const ctx: StoryCtx = {
      id: `${c.title}--${c.name}`,
      canvasElement,
      globals: c.globals,
      parameters: c.story.parameters,
    };
    const result = render!(c.args, ctx);
    expect(result).toBeInstanceOf(HTMLElement);
    expect(canvasElement.contains(result as Node)).toBe(true);
    // a grid, or a chart, a calendar or a Kanban board drawn without one (createChart,
    // createCalendar, createKanban)
    expect(
      canvasElement.querySelector('.gn-root, .gn-chart-standalone, .gn-kanban'),
    ).not.toBeNull();
    const hasGrid = !!canvasElement.querySelector('.gn-root:not(.gn-event-calendar)');
    // a chart, calendar or board without a grid takes the toolbar's theme as grids do
    if (
      !hasGrid &&
      /\bgn-theme-dark\b/.test(String((c.globals as Record<string, unknown>).gridTheme ?? ''))
    )
      expect(
        canvasElement.querySelector(
          '.gn-chart-standalone.gn-theme-dark, .gn-event-calendar.gn-theme-dark, .gn-kanban.gn-theme-dark',
        ),
      ).not.toBeNull();
    // let timers and promises started by the story run once
    await new Promise((r) => setTimeout(r, 0));
    // a re-render (new args) replaces the old grids instead of stacking them
    render!(c.args, ctx);
    expect(canvasElement.querySelectorAll(':scope > .sb-story').length).toBe(1);
    // the docs panel shows the createGrid call of what was rendered
    if (hasGrid) expect(gridSource(ctx.id)).toMatch(/createGrid\(container, \{/);
    if (hasGrid && (c.globals as Record<string, unknown>).gridDir === 'rtl')
      expect(canvasElement.querySelector('.gn-root')!.closest('[dir="rtl"]')).not.toBeNull();
    cleanupStory(canvasElement);
    expect(canvasElement.querySelector('.gn-root, .gn-chart, .gn-kanban')).toBeNull();
    expect(mountedCount()).toBe(0);
  });
});
