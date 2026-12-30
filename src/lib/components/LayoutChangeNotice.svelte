<!--
	Asks, once, about each layout change that waits for an answer from a person who chose "ask me".
	It floats over the page, so asking moves nothing.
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
		<p><strong>A new layout is available.</strong> {change.after}</p>
		<div>
			<button type="button" on:click={() => change && choices.answer(change.id, 'accepted')}>
				Use the new layout
			</button>
			<button type="button" on:click={() => change && choices.answer(change.id, 'declined')}>
				Keep this one
			</button>
			<a href="/settings#interface-changes">Settings</a>
		</div>
	</aside>
{/if}

<style>
	.layout-notice {
		position: fixed;
		left: 1rem;
		bottom: 1rem;
		z-index: 900;
		display: grid;
		gap: 0.75rem;
		max-width: min(24rem, calc(100vw - 2rem));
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

	div {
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
