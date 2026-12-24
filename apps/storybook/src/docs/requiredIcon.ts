/** A control for `icons.required`, by name: Storybook has none for an icon. */
import type { ArgTypes } from '@storybook/html-vite';
import type { IconSpec } from 'gridnova';

/** The marks to choose from, by the name shown. */
export const REQUIRED_ICONS: Record<string, IconSpec | undefined> = {
  '* (default)': undefined,
  'SVG star':
    '<svg viewBox="0 0 24 24" stroke="black" stroke-width="3"><path d="M12 4v16M5 8l14 8M19 8L5 16"/></svg>',
  'dot (markup)': '<span aria-hidden="true" style="font-size:9px">●</span>',
};

// the dot in the name keeps it out of `gridArgs`
const NAME = 'icons.required';

export const requiredIconControl: { argTypes: ArgTypes; args: Record<string, unknown> } = {
  argTypes: {
    [NAME]: {
      name: NAME,
      description: 'The mark of a required column, in its header and its row form label.',
      control: { type: 'select' },
      options: Object.keys(REQUIRED_ICONS),
      table: { category: 'GridOptions', type: { summary: 'IconSpec' } },
    },
  },
  args: { [NAME]: '* (default)' },
};

/** The `icons` option chosen in the control. */
export function requiredIcon(args: Record<string, unknown>): { required?: IconSpec } {
  const required = REQUIRED_ICONS[String(args[NAME])];
  return required ? { required } : {};
}
