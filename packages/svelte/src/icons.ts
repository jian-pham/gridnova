import { flushSync, mount, unmount, type Component } from 'svelte';
import type { GridIconName, GridOptions, IconSpec } from 'gridnova';
import { isCell, type SvelteCell } from './types';

/**
 * An icon for the `icons` prop: anything the core takes (SVG / HTML string, element, or a
 * function with no parameters that returns a node), a Svelte component (`ArrowUp` from
 * lucide-svelte, an SVG component of your own), or `cell(Icon, { size: 14 })` to give it props.
 */
export type SvelteIconSpec = IconSpec | Component<Record<string, unknown>> | SvelteCell;

/** Draws a component once and keeps its markup: the grid copies icons, it does not mount them. */
function markup(component: Component<Record<string, unknown>>, props: Record<string, unknown>) {
  if (typeof document === 'undefined') return undefined; // server: the grid is not drawn there
  const host = document.createElement('div');
  const instance = mount(component, { target: host, props });
  flushSync();
  // Svelte's anchors are comments: the icon needs only its elements
  const html = host.innerHTML.replace(/<!--[\s\S]*?-->/g, '');
  void unmount(instance);
  return html;
}

/** A Svelte icon → what the core draws. Strings, elements and `() => Node` pass through. */
export function toIconSpec(icon: SvelteIconSpec | null | undefined): IconSpec | undefined {
  if (icon === null || icon === undefined) return undefined;
  if (typeof icon === 'string' || (typeof Element !== 'undefined' && icon instanceof Element)) {
    return icon;
  }
  if (isCell(icon)) return markup(icon.component, icon.props);
  if (typeof icon === 'function') {
    // a component takes its anchor (and props); the core's own icon functions take nothing
    if (icon.length >= 1) return markup(icon as Component<Record<string, unknown>>, {});
    return icon as () => Node;
  }
  return String(icon) as IconSpec;
}

const converted = new WeakMap<object, GridOptions['icons']>();

/** The `icons` prop for the core, converted once per object so an unchanged prop stays equal. */
export function convertIcons(
  icons: Partial<Record<GridIconName, SvelteIconSpec>> | undefined,
): GridOptions['icons'] {
  if (!icons) return undefined;
  let out = converted.get(icons);
  if (!out) {
    out = {};
    for (const [name, icon] of Object.entries(icons)) {
      const spec = toIconSpec(icon as SvelteIconSpec);
      if (spec !== undefined) out[name as GridIconName] = spec;
    }
    converted.set(icons, out);
  }
  return out;
}
