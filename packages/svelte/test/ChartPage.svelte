<script lang="ts">
  import { GridNovaChart, type GridNovaChartProps } from '../src/chart';

  interface Sale {
    month: string;
    sales: number;
  }

  let {
    chart = $bindable(null),
    type = $bindable(),
    ...props
  }: GridNovaChartProps<Sale> = $props();
</script>

<GridNovaChart bind:chart bind:type {...props} />
