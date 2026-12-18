import { afterEach, describe, expect, it } from 'vitest';
import { createSelect } from '../src/ui/Select';

describe('drop-down choices without a label', () => {
  let container: HTMLElement;
  afterEach(() => container?.remove());

  const open = (localeText?: { blank?: string }) => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const control = createSelect(
      { localeText },
      {
        options: [
          { value: '', label: '' },
          { value: 'n', label: 'North' },
        ],
        value: 'n',
        container,
        onChange: () => {},
      },
    );
    container.appendChild(control.el);
    control.el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    const list = document.getElementById(control.el.getAttribute('aria-controls') ?? '');
    return [...(list?.querySelectorAll('.gn-list-option') ?? [])];
  };

  it('names the empty choice for screen readers, in the grid language', () => {
    const [empty, north] = open();
    expect(empty.getAttribute('aria-label')).toBe('(blank)');
    expect(north.hasAttribute('aria-label')).toBe(false);
    container.remove();
    expect(open({ blank: '(trống)' })[0].getAttribute('aria-label')).toBe('(trống)');
  });
});
