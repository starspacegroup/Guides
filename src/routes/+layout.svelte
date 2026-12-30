<script lang="ts">
	import { browser } from '$app/environment';
	import { page } from '$app/stores';
	import CommandPalette from '$lib/components/CommandPalette.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import LayoutChangeNotice from '$lib/components/LayoutChangeNotice.svelte';
	import Navigation from '$lib/components/Navigation.svelte';
	import UpdateWatcher from '$lib/components/UpdateWatcher.svelte';
	import { showCommandPalette, toggleCommandPalette } from '$lib/stores/commandPalette';
	import { FULL_WIDTH, interfaceChoices, useNewLayout } from '$lib/stores/interfaceChanges';
	import { resolvedTheme } from '$lib/stores/theme';
	import { rainbowTitleRegion } from '$lib/utils/rainbow-title';
	import {
		applyDocumentTheme,
		canUseDocument,
		markAppHydrated,
		shouldToggleCommandPaletteShortcut
	} from '$lib/utils/layout-client';
	import type { PublicGuideCollection } from '$lib/cms/types';
	import { onMount } from 'svelte';
	import '../app.css';
	import type { PageData } from './$types';

	export let data = {} as PageData & {
		guideCollections?: PublicGuideCollection[];
	};

	// Pages where we don't show the footer (full-screen experiences)
	$: hideFooter =
		$page.url.pathname.startsWith('/chat') ||
		$page.url.pathname.startsWith('/admin') ||
		$page.url.pathname.startsWith('/setup');

	$: if (browser || canUseDocument()) {
		applyDocumentTheme($resolvedTheme);
	}

	$: if (browser || canUseDocument()) {
		const wide = useNewLayout(
			$interfaceChoices.preference,
			$interfaceChoices.answers[FULL_WIDTH],
			false
		);
		if (wide) document.documentElement.setAttribute('data-layout', 'wide');
		else document.documentElement.removeAttribute('data-layout');
	}

	onMount(() => {
		markAppHydrated();

		// Listen for keyboard shortcuts (Cmd/Ctrl + K, Cmd/Ctrl + Shift + P)
		const handleKeydown = (e: KeyboardEvent) => {
			if (shouldToggleCommandPaletteShortcut(e)) {
				e.preventDefault();
				toggleCommandPalette();
			}
		};

		window.addEventListener('keydown', handleKeydown);
		return () => window.removeEventListener('keydown', handleKeydown);
	});
</script>

<UpdateWatcher />
<LayoutChangeNotice />

<div class="app">
	<Navigation user={data.user} onCommandPaletteClick={toggleCommandPalette} />

	<main use:rainbowTitleRegion>
		<slot />
	</main>

	{#if !hideFooter}
		<Footer />
	{/if}

	<CommandPalette
		bind:show={$showCommandPalette}
		hasAIProviders={data.hasAIProviders}
		guideCollections={data.guideCollections}
		user={data.user}
	/>
</div>

<style>
	.app {
		display: flex;
		flex-direction: column;
		min-height: 100vh;
		min-height: 100svh;
	}

	main {
		flex: 1;
		width: 100%;
		display: flex;
		flex-direction: column;
		padding-bottom: var(--spacing-2xl);
	}
</style>
