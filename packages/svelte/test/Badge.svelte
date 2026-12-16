<script lang="ts">
  import { getContext } from 'svelte';

  let { value }: { value: string } = $props();
  const theme = getContext<string>('theme') ?? 'light';
</script>

<span class="badge badge-{theme}">{value}</span>
