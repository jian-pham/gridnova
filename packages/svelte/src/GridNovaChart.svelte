<script lang="ts" generics="R = Record<string, unknown>">
  import { onMount } from 'svelte';
  import { createChart, type ChartHandle, type ChartOptions } from 'gridnova-charts';
  import type { GridNovaChartProps } from './chartTypes';

  let {
    chart = $bindable(null),
    type = $bindable(),
    class: className = undefined,
    style = undefined,
    ...rest
  }: GridNovaChartProps<R> = $props();

  /** Handlers are called through wrappers, so they are not options to compare. */
  const HANDLERS = new Set(['onMarkClick', 'onTypeChange']);

  /** The options as given, without the handlers. */
  function pickOptions(props: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) if (!HANDLERS.has(k)) out[k] = v;
    return out;
  }

  let host: HTMLDivElement;
  let handle: ChartHandle<R> | null = null;
  /** What the chart was last given, to send only what changed. */
  let applied: Record<string, unknown> = {};

  // onMount does not run during SSR: the chart is only created in the browser
  onMount(() => {
    const options = { ...pickOptions(rest as Record<string, unknown>), type };
    const c = createChart<R>(host, {
      ...(options as unknown as ChartOptions<R>),
      // the current props each time, so the handlers can change freely
      onMarkClick: (point, event) => rest.onMarkClick?.(point, event),
      onTypeChange: (t) => {
        // the chart has it already: `bind:type` follows without a setType back
        applied = { ...applied, type: t };
        type = t;
        rest.onTypeChange?.(t);
      },
    });
    handle = c;
    applied = options;
    chart = c;
    return () => {
      c.destroy();
      handle = null;
      chart = null;
    };
  });

  // push changed props into the chart
  $effect(() => {
    const next: Record<string, unknown> = { ...pickOptions(rest as Record<string, unknown>), type };
    if (!handle) return;
    const changed: Record<string, unknown> = {};
    let newType: ChartOptions<R>['type'];
    for (const [k, v] of Object.entries(next)) {
      if (applied[k] === v) continue;
      if (k === 'data') handle.setData((v as R[]) ?? []);
      else if (k === 'type') newType = v as ChartOptions<R>['type'];
      else changed[k] = v;
    }
    applied = next;
    if (Object.keys(changed).length) handle.setOptions(changed);
    // after the options: a new type draws once with them
    if (newType) handle.setType(newType);
  });
</script>

<div bind:this={host} class={className} {style}></div>
