<svelte:options accessors={true} />

<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import type { PublicGuideCollection } from '$lib/cms/types';
	import { hasOpenOverlay, isMacPlatform, matchShortcut, shortcutLabel } from '$lib/stores/shortcuts';
	import {
		resolvedTheme,
		systemTheme,
		themePreference,
		type ThemePreference
	} from '$lib/stores/theme';
	import { onDestroy, tick } from 'svelte';

	export let show = false;
	export let hasAIProviders = false;
	export let guideCollections: PublicGuideCollection[] = [];
	/** The signed-in user. Commands the user cannot use are left out. */
	export let user: { isOwner?: boolean; isAdmin?: boolean } | null = null;

	let searchInput: HTMLInputElement;
	let commandsContainer: HTMLDivElement;
	let query = '';
	let selectedIndex = 0;
	let previousShow = false;
	let previewTheme: string | null = null;
	let opener: HTMLElement | null = null;
	let overlayWasOpen = false;
	const mac = isMacPlatform(browser ? navigator : undefined);

	onDestroy(() => {
		if (browser) {
			document.body.style.overflow = '';
		}
	});

	interface Command {
		id: string;
		label: string;
		description: string;
		action: () => void;
		icon: string;
		badge?: string;
		searchTerms?: string[];
		onPreview?: () => void;
		onPreviewEnd?: () => void;
	}

	function normalizeSearchValue(value: string) {
		return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
	}

	function tokenizeSearchValue(value: string) {
		return value
			.toLowerCase()
			.split(/[^a-z0-9]+/)
			.filter(Boolean);
	}

	/** 0 means no match. A higher number is a better match. */
	function scoreCommand(command: Command, searchQuery: string): number {
		const query = normalizeSearchValue(searchQuery);
		if (!query) return 1;

		const label = normalizeSearchValue(command.label);
		const extra = [command.id, command.badge ?? '', ...(command.searchTerms ?? [])];
		if (label === query) return 100;
		if (label.startsWith(query)) return 80;
		if (tokenizeSearchValue(command.label).some((token) => token.startsWith(query))) return 65;
		if (label.includes(query)) return 50;
		if (extra.some((field) => normalizeSearchValue(field).includes(query))) return 30;
		if (normalizeSearchValue(command.description).includes(query)) return 20;

		const tokens = [command.label, command.description, ...extra].flatMap(tokenizeSearchValue);
		const every = tokenizeSearchValue(searchQuery).every((wanted) =>
			tokens.some((token) => token.includes(wanted))
		);
		return every ? 10 : 0;
	}

	function rankCommands(list: Command[], searchQuery: string): Command[] {
		return list
			.map((command) => ({ command, score: scoreCommand(command, searchQuery) }))
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score)
			.map((entry) => entry.command);
	}

	function setTheme(preference: ThemePreference) {
		themePreference.set(preference);
		applyTheme(preference === 'system' ? $systemTheme : preference);
	}

	function applyTheme(theme: 'light' | 'dark') {
		if (browser) {
			document.documentElement.setAttribute('data-theme', theme);
		}
	}

	function previewThemeChange(theme: 'light' | 'dark') {
		previewTheme = theme;
		applyTheme(theme);
	}

	function endPreview() {
		if (previewTheme !== null) {
			previewTheme = null;
			applyTheme($resolvedTheme);
		}
	}

	$: collectionCommands = guideCollections.map((guideCollection) => ({
		id: `collection-${guideCollection.slug}`,
		label: `Browse ${guideCollection.name}`,
		description: `${guideCollection.publishedCount} published guides in ${guideCollection.name}`,
		action: () => goto(guideCollection.href),
		icon: '🧭',
		searchTerms: [guideCollection.slug, guideCollection.href, guideCollection.name]
	}));

	$: guideCommands = guideCollections.flatMap((guideCollection) =>
		guideCollection.items.map((guide) => ({
			id: `guide-${guide.href}`,
			label: guide.title,
			description: `Open ${guideCollection.name}`,
			action: () => goto(guide.href),
			icon: '📄',
			searchTerms: [guide.href, guideCollection.slug, guideCollection.name]
		}))
	);

	const guestCommands: Command[] = [
		{
			id: 'login',
			label: 'Sign In',
			description: 'Go to login page',
			action: () => goto('/auth/login'),
			icon: '🔐',
			searchTerms: ['login', 'log in', 'signin', 'sign-in']
		},
		{
			id: 'signup',
			label: 'Sign Up',
			description: 'Create a new account',
			action: () => goto('/auth/signup'),
			icon: '✨',
			searchTerms: ['register', 'signup', 'sign-up']
		}
	];

	$: commands = [
		{
			id: 'home',
			label: 'Home',
			description: 'Go to home page',
			action: () => goto('/'),
			icon: '🏠'
		},
		...(hasAIProviders
			? [
					{
						id: 'chat',
						label: 'Chat',
						description: 'Open LLM chat interface',
						action: () => goto('/chat'),
						icon: '💬'
					}
				]
			: []),
		...collectionCommands,
		...guideCommands,
		...(user?.isOwner || user?.isAdmin
			? [
					{
						id: 'admin-cms',
						label: 'Open Admin CMS',
						description: 'Manage sections and guide content',
						action: () => goto('/admin/cms'),
						icon: '🛠️'
					}
				]
			: []),
		...(user ? [] : guestCommands),
		{
			id: 'theme-light',
			label: 'Light Theme',
			description: `Switch to light mode${$systemTheme === 'light' ? ' (System preset)' : ''}`,
			action: () => {
				setTheme('light');
				show = false;
			},
			icon: '☀️',
			badge: $themePreference === 'light' ? '✓ Active' : undefined,
			onPreview: () => previewThemeChange('light'),
			onPreviewEnd: endPreview
		},
		{
			id: 'theme-dark',
			label: 'Dark Theme',
			description: `Switch to dark mode${$systemTheme === 'dark' ? ' (System preset)' : ''}`,
			action: () => {
				setTheme('dark');
				show = false;
			},
			icon: '🌙',
			badge: $themePreference === 'dark' ? '✓ Active' : undefined,
			onPreview: () => previewThemeChange('dark'),
			onPreviewEnd: endPreview
		},
		{
			id: 'theme-system',
			label: 'System Theme',
			description: `Follow system preference (currently ${$systemTheme})`,
			action: () => {
				setTheme('system');
				show = false;
			},
			icon: '💻',
			badge: $themePreference === 'system' ? '✓ Active' : undefined,
			onPreview: () => previewThemeChange($systemTheme),
			onPreviewEnd: endPreview
		}
	] as Command[];

	$: filteredCommands = rankCommands(commands, query);
	$: resultCount = filteredCommands.length;
	$: showAskAI = resultCount === 0 && Boolean(query.trim()) && hasAIProviders;
	$: activeId =
		resultCount > 0
			? `command-option-${selectedIndex}`
			: showAskAI
				? 'command-option-ai'
				: undefined;

	$: if (filteredCommands.length === 0 || selectedIndex >= filteredCommands.length) {
		selectedIndex = 0;
	}

	$: if (show && !previousShow) {
		// Only reset when transitioning from closed to open
		previousShow = true;
		query = '';
		selectedIndex = 0;
		if (browser) {
			opener = document.activeElement as HTMLElement | null;
			document.body.style.overflow = 'hidden';
		}
		tick().then(() => {
			searchInput?.focus();
		});
	} else if (!show && previousShow) {
		// Closed by a command, a key, the backdrop or the store: clean up in one place.
		previousShow = false;
		endPreview();
		if (browser) {
			document.body.style.overflow = '';
			if (opener?.isConnected) opener.focus();
			opener = null;
		}
	}

	/** Runs before anything else handles the key, so a menu that closes on Escape still counts. */
	function noteOverlay(e: KeyboardEvent) {
		if (!show && e.key === 'Escape') overlayWasOpen = hasOpenOverlay(document);
	}

	function moveSelection(step: number) {
		if (resultCount === 0) return;
		filteredCommands[selectedIndex]?.onPreviewEnd?.();
		selectedIndex = Math.max(0, Math.min(selectedIndex + step, resultCount - 1));
		filteredCommands[selectedIndex]?.onPreview?.();
		tick().then(() => {
			document
				.getElementById(`command-option-${selectedIndex}`)
				?.scrollIntoView?.({ block: 'nearest' });
		});
	}

	function handleInput() {
		endPreview();
		selectedIndex = 0;
	}

	function handleKeydown(e: KeyboardEvent) {
		if (!show) {
			if (matchShortcut(e)?.id === 'palette-escape' && !overlayWasOpen) {
				e.preventDefault();
				show = true;
			}
			return;
		}

		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			moveSelection(e.key === 'ArrowDown' ? 1 : -1);
		} else if (e.key === 'Tab') {
			// Focus stays on the search field. The arrows move through the results.
			e.preventDefault();
			searchInput?.focus();
		} else if (e.key === 'Enter') {
			e.preventDefault();
			if (e.repeat) return;
			if (filteredCommands.length > 0) {
				executeCommand(filteredCommands[selectedIndex]);
			} else if (hasAIProviders) {
				sendToAIChat();
			}
		} else if (e.key === 'Escape') {
			e.preventDefault();
			if (query) {
				query = '';
				handleInput();
			} else {
				closeCommandPalette();
			}
		}
	}

	function executeCommand(command: Command) {
		if (command) {
			command.action();
			show = false;
		}
	}

	function sendToAIChat() {
		const trimmedQuery = query.trim();
		if (trimmedQuery) {
			goto(`/chat?q=${encodeURIComponent(trimmedQuery)}`);
			show = false;
		}
	}

	function handleBackdropClick(e: MouseEvent) {
		if (e.target === e.currentTarget) {
			show = false;
		}
	}

	function handleBackdropWheel(e: WheelEvent) {
		if (commandsContainer) {
			e.preventDefault();
			commandsContainer.scrollTop += e.deltaY;
		}
	}

	function closeCommandPalette() {
		show = false;
	}
</script>

<svelte:window on:keydown|capture={noteOverlay} on:keydown={handleKeydown} />

{#if show}
	<div
		class="palette-overlay"
		on:click={handleBackdropClick}
		on:wheel|nonpassive={handleBackdropWheel}
		role="presentation"
	>
		<div
			class="palette"
			role="dialog"
			aria-modal="true"
			aria-label="Command palette"
			data-command-palette
		>
			<div class="search-box">
				<svg
					class="search-icon"
					width="20"
					height="20"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
				>
					<circle cx="11" cy="11" r="8"></circle>
					<path d="m21 21-4.35-4.35"></path>
				</svg>
				<input
					bind:this={searchInput}
					bind:value={query}
					on:input={handleInput}
					type="text"
					role="combobox"
					aria-label="Search commands"
					aria-autocomplete="list"
					aria-expanded="true"
					aria-controls="command-listbox"
					aria-activedescendant={activeId}
					autocomplete="off"
					placeholder={hasAIProviders ? 'Search commands or ask AI anything...' : 'Search/Commands'}
					class="search-input"
				/>
			</div>

			<p class="sr-only" role="status">{resultCount} {resultCount === 1 ? 'result' : 'results'}</p>

			<div
				class="commands"
				id="command-listbox"
				role="listbox"
				aria-label="Commands"
				bind:this={commandsContainer}
			>
				{#each filteredCommands as command, i}
					<button
						type="button"
						id="command-option-{i}"
						role="option"
						aria-selected={i === selectedIndex}
						tabindex="-1"
						class="command"
						class:selected={i === selectedIndex}
						on:click={() => executeCommand(command)}
						on:mouseenter={() => {
							selectedIndex = i;
							command.onPreview?.();
						}}
						on:mouseleave={() => command.onPreviewEnd?.()}
						on:focus={() => {
							selectedIndex = i;
							command.onPreview?.();
						}}
						on:blur={() => command.onPreviewEnd?.()}
					>
						<span class="command-icon">{command.icon}</span>
						<div class="command-info">
							<div class="command-label">
								{command.label}
								{#if command.badge}
									<span class="command-badge">{command.badge}</span>
								{/if}
							</div>
							<div class="command-description">{command.description}</div>
						</div>
					</button>
				{:else}
					{#if showAskAI}
						<p class="no-results" role="presentation">No matches for “{query.trim()}”</p>
						<button
							type="button"
							id="command-option-ai"
							role="option"
							aria-selected="true"
							tabindex="-1"
							class="command ai-chat-fallback"
							on:click={sendToAIChat}
						>
							<span class="command-icon">🤖</span>
							<div class="command-info">
								<div class="command-label">Ask AI: "{query.trim()}"</div>
								<div class="command-description">Send this question to the AI chat</div>
							</div>
						</button>
					{:else}
						<p class="no-results">No matches for “{query.trim()}”</p>
					{/if}
				{/each}
			</div>

			<div class="footer">
				<div class="hint">
					<span class="hint-item"><kbd>{shortcutLabel('palette-alt', mac)}</kbd> to toggle</span>
					<span class="hint-item"><kbd>↑↓</kbd> to navigate</span>
					<span class="hint-item"><kbd>↵</kbd> to select</span>
					<span class="hint-item"><kbd>Esc</kbd> to clear, then close</span>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.palette-overlay {
		position: fixed;
		inset: 0;
		background: var(--color-overlay);
		backdrop-filter: blur(4px);
		display: flex;
		align-items: flex-start;
		justify-content: center;
		padding-top: 20vh;
		z-index: 1000;
		animation: fadeIn 0.2s ease;
	}

	@keyframes fadeIn {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	.palette {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-xl);
		width: 90%;
		max-width: 600px;
		max-height: 60vh;
		display: flex;
		flex-direction: column;
		animation: slideDown 0.2s ease;
	}

	@media (max-width: 768px) {
		.palette {
			width: 95%;
			max-width: 500px;
		}
	}

	@media (max-width: 480px) {
		.palette {
			width: 95%;
			max-width: none;
		}

		.search-box {
			padding: var(--spacing-sm);
		}

		.search-icon {
			width: 14px;
			height: 14px;
		}

		.command {
			padding: var(--spacing-xs);
			gap: var(--spacing-xs);
		}

		.command-icon {
			font-size: 0.938rem;
		}

		.command-label {
			font-size: 0.688rem;
		}

		.command-badge {
			font-size: 0.563rem;
			padding: 0.0625rem 0.25rem;
		}

		.command-description {
			font-size: 0.625rem;
			line-height: 1.4;
		}

		.no-results {
			font-size: 0.688rem;
			padding: var(--spacing-sm);
		}

		.hint {
			font-size: 0.563rem;
			gap: 0.188rem;
		}

		kbd {
			font-size: 0.563rem;
			padding: 0.0625rem 0.188rem;
		}
	}

	@keyframes slideDown {
		from {
			transform: translateY(-20px);
			opacity: 0;
		}
		to {
			transform: translateY(0);
			opacity: 1;
		}
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.search-box {
		display: flex;
		align-items: center;
		gap: var(--spacing-sm);
		padding: var(--spacing-md);
		border-bottom: 1px solid var(--color-border);
	}

	.search-icon {
		color: var(--color-text-secondary);
		flex-shrink: 0;
	}

	.search-input {
		flex: 1;
		background: transparent;
		border: none;
		outline: none;
		font-size: 1rem;
		color: var(--color-text);
	}

	.search-input::placeholder {
		color: var(--color-text-secondary);
	}

	.commands {
		overflow-y: auto;
		max-height: 400px;
		overscroll-behavior: contain;
	}

	.command {
		width: 100%;
		display: flex;
		align-items: center;
		gap: var(--spacing-md);
		padding: var(--spacing-sm) var(--spacing-md);
		background: transparent;
		border: none;
		cursor: pointer;
		transition: background var(--transition-fast);
		text-align: left;
	}

	.command:hover,
	.command.selected {
		background: var(--color-surface-hover);
	}

	.command-icon {
		font-size: 1.5rem;
		flex-shrink: 0;
	}

	.command-info {
		flex: 1;
		min-width: 0;
	}

	.command-label {
		font-weight: 500;
		color: var(--color-text);
		margin-bottom: 0.125rem;
		display: flex;
		align-items: center;
		gap: var(--spacing-sm);
	}

	.command-badge {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--color-primary);
		background: var(--color-surface-hover);
		padding: 0.125rem 0.5rem;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-primary);
	}

	.command-description {
		font-size: 0.875rem;
		color: var(--color-text-secondary);
	}

	.no-results {
		padding: var(--spacing-xl);
		text-align: center;
		color: var(--color-text-secondary);
	}

	.footer {
		padding: var(--spacing-sm) var(--spacing-md);
		border-top: 1px solid var(--color-border);
	}

	.hint {
		display: flex;
		align-items: center;
		gap: var(--spacing-sm);
		font-size: 0.75rem;
		color: var(--color-text-secondary);
		flex-wrap: wrap;
	}

	.hint-item {
		white-space: nowrap;
	}

	kbd {
		background: var(--color-background);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		padding: 0.125rem 0.375rem;
		font-family: var(--font-mono);
		font-size: 0.7rem;
	}
</style>

