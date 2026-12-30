<!-- Keeps the admin menu on screen when one page fails, and shows what the server said. -->
<script lang="ts">
	import { page } from '$app/stores';
</script>

<svelte:head>
	<title>Error {$page.status} - Admin</title>
</svelte:head>

<h1>This page did not load</h1>
<p role="alert">{$page.error?.message ?? 'Unknown error'} ({$page.status})</p>

<style>
	h1,
	p {
		color: var(--color-text);
	}
</style>
