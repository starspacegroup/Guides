<!--
	One in the root layout: takes a new deploy of the app without losing anything (dirac docs/in-app-updates.md).
	SvelteKit says when there is a new build; $lib/updates/policy.ts says when to load it.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { updated } from '$app/stores';
	import { isHeld, trackEdits } from '$lib/updates/guards';
	import { handleChunkError } from '$lib/updates/chunk';
	import { createUpdater } from '$lib/updates/updater';

	/** How often a visible page asks. */
	export let intervalMs = 60_000;
	/** Tests pass their own; a real page reloads itself. */
	export let reload: () => void = () => window.location.reload();
	export let load: (href: string) => void = (href) => window.location.assign(href);

	// The one alert: an offer to update, then (with unsaved work) the question.
	let notice: 'offer' | 'confirm' | null = null;
	let updateNow = () => {};
	let answer = (_yes: boolean) => {};

	const updater = createUpdater({
		check: () => updated.check(),
		held: () => isHeld(document),
		reload: () => reload(),
		load: (href) => load(href),
		offer: (run) => {
			updateNow = run;
			notice = 'offer';
		},
		confirm: () =>
			new Promise<boolean>((resolve) => {
				answer = resolve;
				notice = 'confirm';
			})
	});

	beforeNavigate((navigation) => {
		if (updater.navigate(navigation)) navigation.cancel();
	});

	onMount(() => {
		const stopTracking = trackEdits(document);
		// Also true when SvelteKit's own polling or a failed load found the new build first.
		const unsubscribe = updated.subscribe((isNew) => {
			if (isNew) updater.setReady();
		});
		const onVisibility = () => void updater.visibility(document.hidden);
		const onOnline = () => void updater.poll();
		const onPreloadError = (event: Event) =>
			handleChunkError(event, {
				held: () => isHeld(document),
				online: () => navigator.onLine,
				storage: () => window.sessionStorage,
				reload: () => reload(),
				offer: () => updater.setReady()
			});
		const timer = setInterval(() => {
			if (!document.hidden) void updater.poll();
		}, intervalMs);
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('online', onOnline);
		window.addEventListener('vite:preloadError', onPreloadError);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('online', onOnline);
			window.removeEventListener('vite:preloadError', onPreloadError);
			unsubscribe();
			stopTracking();
		};
	});
</script>

{#if notice}
	<div class="update-notice" role="status" data-no-guard>
		{#if notice === 'offer'}
			<p>A new version is ready.</p>
			<button type="button" on:click={updateNow}>Update now</button>
		{:else}
			<p>Something on this page is not saved. Updating now throws it away.</p>
			<button type="button" on:click={() => answer(false)}>Keep my work</button>
			<button type="button" on:click={() => answer(true)}>Update anyway</button>
		{/if}
	</div>
{/if}

<style>
	.update-notice {
		position: fixed;
		right: 1rem;
		bottom: 1rem;
		z-index: 1000;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		max-width: min(28rem, calc(100vw - 2rem));
		padding: 0.75rem 1rem;
		border: 1px solid var(--color-border);
		border-radius: 0.5rem;
		background: var(--color-surface);
		color: var(--color-text);
	}
	p {
		margin: 0;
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
