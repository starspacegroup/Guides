<script lang="ts">
	import { onMount } from 'svelte';
	let mounted = false;
	onMount(() => {
		mounted = true;
	});
</script>

<p>{mounted ? 'mounted' : 'not mounted'}</p>
