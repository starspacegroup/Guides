<script lang="ts">
	import InterfaceSettings from '$lib/components/InterfaceSettings.svelte';
	import SharingMeta from '$lib/components/SharingMeta.svelte';
</script>

<SharingMeta title="Settings" description="Choose what happens when a release moves controls." />

<div class="container settings">
	<h1>Settings</h1>
	<InterfaceSettings />
</div>

<style>
	.settings {
		padding-top: var(--spacing-xl);
		max-width: var(--shell-max-width, 48rem);
	}
</style>
