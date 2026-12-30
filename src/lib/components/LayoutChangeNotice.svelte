<!--
	Asks, once, about each layout change that waits for an answer from a person who chose "ask me".
	It sits in the empty part of the top bar, so asking moves and covers nothing until opened.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import {
		INTERFACE_CHANGES,
		interfaceChoices,
		type InterfaceChange
	} from '$lib/stores/interfaceChanges';

	export let changes: readonly InterfaceChange[] = INTERFACE_CHANGES;
	export let choices = interfaceChoices;

	let matching = new Set<string>();

	$: change =
		$choices.preference === 'ask'
			? changes.find((c) => !c.forced && matching.has(c.id) && !$choices.answers[c.id])
			: undefined;

	onMount(() => {
		const queries = changes.map((c) => ({ id: c.id, query: window.matchMedia(c.media ?? 'all') }));
		const read = () => {
			matching = new Set(queries.filter(({ query }) => query.matches).map(({ id }) => id));
		};
		read();
		for (const { query } of queries) query.addEventListener('change', read);
		return () => {
			for (const { query } of queries) query.removeEventListener('change', read);
		};
	});
</script>

{#if change}
	<aside class="layout-notice" aria-label="A layout change is available">
		<details>
			<summary>New layout available</summary>
			<div class="panel">
				<p>{change.after}</p>
				<div>
					<button type="button" on:click={() => change && choices.answer(change.id, 'accepted')}>
						Use the new layout
					</button>
					<button type="button" on:click={() => change && choices.answer(change.id, 'declined')}>
						Keep this one
					</button>
					<a href="/settings#interface-changes">Settings</a>
				</div>
			</div>
		</details>
	</aside>
{/if}

<style>
	/* Between the logo and the command palette button. */
	.layout-notice {
		position: fixed;
		top: 10px;
		right: calc(50% + 5rem);
		z-index: 60;
		font-size: 0.875rem;
	}

	summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		padding: 0 0.75rem;
		border: 1px solid var(--color-primary);
		border-radius: 0.375rem;
		background: var(--color-surface);
		color: var(--color-text);
		white-space: nowrap;
		cursor: pointer;
	}

	.panel {
		position: absolute;
		top: 3.25rem;
		right: 0;
		display: grid;
		gap: 0.75rem;
		width: 24rem;
		padding: 0.75rem 1rem;
		border: 1px solid var(--color-border);
		border-radius: 0.5rem;
		background: var(--color-surface);
		color: var(--color-text);
		box-shadow: var(--shadow-lg);
	}

	p {
		margin: 0;
	}

	.panel div {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	button {
		min-height: 2.75rem;
		padding: 0 1rem;
		border: 1px solid var(--color-border);
		border-radius: 0.375rem;
		background: var(--color-background);
		color: var(--color-text);
		cursor: pointer;
	}
</style>
