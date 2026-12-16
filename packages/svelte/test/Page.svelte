<script lang="ts">
  import { setContext } from 'svelte';
  import { GridNova, type GridNovaProps } from '../src';

  interface Row {
    id: number;
    name: string;
  }

  let { api = $bindable(null), ...props }: GridNovaProps<Row> = $props();
  setContext('theme', 'dark');
</script>

<GridNova bind:api {...props} />
