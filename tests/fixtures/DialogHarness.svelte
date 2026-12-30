<script lang="ts">
	import Dialog from '../../src/lib/components/Dialog.svelte';

	export let onClose: () => void;
	export let closeOnBackdrop = false;
</script>

<Dialog label="Edit thing" {onClose} {closeOnBackdrop}>
	<div>
		<input id="first" data-autofocus />
		<button id="last">Save</button>
	</div>
</Dialog>
