<script lang="ts">
	export let text: string;
	export let label: string;

	let status = '';

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			status = 'Copied';
		} catch {
			status = 'Select the text and copy it';
		}
		setTimeout(() => (status = ''), 3000);
	}
</script>

<div class="block">
	<pre><code>{text}</code></pre>
	<div class="bar">
		<button type="button" on:click={copy}>Copy {label}</button>
		<span role="status">{status}</span>
	</div>
</div>

<style>
	.block {
		min-width: 0;
		border: 1px solid var(--color-code-border);
		border-radius: var(--radius-md);
		background: var(--color-code-surface);
		color: var(--color-code-text);
	}
	pre {
		margin: 0;
		padding: var(--spacing-md);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: var(--spacing-sm);
		padding: var(--spacing-sm) var(--spacing-md);
		border-top: 1px solid var(--color-code-border);
	}
	button {
		min-height: 2.75rem;
		padding: 0 1rem;
		border: 1px solid var(--color-code-border);
		border-radius: var(--radius-md);
		background: var(--color-code-surface-hover);
		color: var(--color-code-text);
		cursor: pointer;
	}
</style>
