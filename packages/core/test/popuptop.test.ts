import { afterEach, describe, expect, it } from 'vitest';
import { popupTop } from '../src/ui/elements';

const rect = (top: number, bottom: number) => ({ top, bottom }) as DOMRect;
const tall = window.innerHeight;
const screen = (h: number) =>
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });

afterEach(() => screen(tall));

describe('popupTop', () => {
  it('opens under the anchor when it fits, else over it', () => {
    screen(800);
    expect(popupTop(rect(100, 130), 300)).toEqual({ top: 132 });
    expect(popupTop(rect(600, 630), 300)).toEqual({ top: 298 });
  });

  it('fitting neither side: the roomier one, cut to its room, the anchor left in view', () => {
    screen(560);
    // a cell near the bottom, a calendar taller than the room over it
    expect(popupTop(rect(500, 540), 520)).toEqual({ top: 4, maxHeight: 494 });
    // more room below
    expect(popupTop(rect(100, 130), 500)).toEqual({ top: 132, maxHeight: 424 });
  });
});
