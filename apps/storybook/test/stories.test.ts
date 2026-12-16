/**
 * Smoke test: every story renders a grid without throwing, and tears it down on cleanup.
 * It calls each story's render with its args, as Storybook does, in jsdom.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanupStory, mountedCount, type StoryCtx } from '../src/support';

type Render = (args: Record<string, unknown>, ctx: StoryCtx) => unknown;
interface StoryLike {
  args?: Record<string, unknown>;
  parameters?: StoryCtx['parameters'];
  render?: Render;
}
interface StoryModule {
  default: { title: string; args?: Record<string, unknown>; render?: Render };
  [name: string]: unknown;
}

const modules = import.meta.glob<StoryModule>('../src/**/*.stories.ts', { eager: true });

const cases = Object.entries(modules).flatMap(([file, mod]) =>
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

afterEach(() => {
  document.body.innerHTML = '';
});

describe('stories', () => {
  it('finds the story files', () => {
    expect(Object.keys(modules).length).toBeGreaterThan(5);
    expect(cases.length).toBeGreaterThan(40);
  });

  it.each(cases.map((c) => [`${c.title} / ${c.name}`, c] as const))(
    '%s renders',
    async (_label, c) => {
      const render = c.story.render ?? c.meta.render;
      expect(render, 'story has a render function').toBeTypeOf('function');
      const canvasElement = document.createElement('div');
      document.body.appendChild(canvasElement);
      const ctx: StoryCtx = {
        canvasElement,
        globals: { gridTheme: '' },
        parameters: c.story.parameters,
      };
      const result = render!({ ...c.meta.args, ...c.story.args }, ctx);
      expect(result).toBeInstanceOf(HTMLElement);
      expect(canvasElement.contains(result as Node)).toBe(true);
      expect(canvasElement.querySelector('.gn-root')).not.toBeNull();
      // let timers and promises started by the story run once
      await new Promise((r) => setTimeout(r, 0));
      // a re-render (new args) replaces the old grids instead of stacking them
      render!({ ...c.meta.args, ...c.story.args }, ctx);
      expect(canvasElement.querySelectorAll(':scope > .sb-story').length).toBe(1);
      cleanupStory(canvasElement);
      expect(canvasElement.querySelector('.gn-root')).toBeNull();
      expect(mountedCount()).toBe(0);
    },
  );
});
