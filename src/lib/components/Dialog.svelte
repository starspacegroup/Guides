<!--
  The one modal. Mount it to open it, and unmount it to close it. It takes focus, keeps it,
  gives it back, locks page scroll, and asks to close on Escape. A backdrop click closes only
  dialogs that hold nothing to lose (`closeOnBackdrop`).
-->
<script lang="ts" context="module">
	let restore: () => void = () => {};

	// The count lives on the body it locks, so it cannot outlast that document.
	const locks = () => Number(document.body.dataset.scrollLocks ?? 0);

	// iOS ignores overflow:hidden on body, so the body is also fixed in place.
	function lockScroll() {
		const count = locks();
		document.body.dataset.scrollLocks = String(count + 1);
		if (count > 0) return;
		const { style } = document.body;
		const y = window.scrollY;
		const before = [style.overflow, style.position, style.top, style.width];
		style.position = 'fixed';
		style.top = `-${y}px`;
		style.width = '100%';
		style.overflow = 'hidden';
		restore = () => {
			[style.overflow, style.position, style.top, style.width] = before;
			if (y) window.scrollTo(0, y);
		};
	}

	function unlockScroll() {
		const count = locks() - 1;
		if (count > 0) {
			document.body.dataset.scrollLocks = String(count);
			return;
		}
		delete document.body.dataset.scrollLocks;
		restore();
	}

	// Safari does not focus a button on click, so also remember the last control pressed.
	let lastPressed: HTMLElement | null = null;
	if (typeof document !== 'undefined') {
		document.addEventListener(
			'click',
			(event) => {
				const control = (event.target as Element | null)?.closest?.('button, a[href]');
				if (control && !control.closest('dialog')) lastPressed = control as HTMLElement;
			},
			true
		);
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';

	export let label: string;
	export let onClose: () => void;
	export let closeOnBackdrop = false;

	let dialog: HTMLDialogElement;

	// Read before this dialog's own content can take focus.
	const opener =
		typeof document === 'undefined'
			? null
			: document.activeElement && document.activeElement !== document.body
				? (document.activeElement as HTMLElement)
				: lastPressed;

	const FOCUSABLE =
		'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
		'textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

	const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));

	// An action, not onMount: it runs as soon as the element is in the page, and only there.
	function modal(node: HTMLDialogElement) {
		dialog = node;
		lockScroll();
		// The element is attached after this call returns, and showModal needs it attached.
		tick().then(() => {
			if (!node.isConnected) return;
			if (typeof node.showModal === 'function' && !node.open) node.showModal();
			else node.setAttribute('open', '');
			(node.querySelector<HTMLElement>('[data-autofocus]') ?? focusable()[0] ?? node).focus();
		});

		return {
			destroy() {
				unlockScroll();
				// Wait for the removal, so focus does not fall back to body afterwards.
				const main = () => document.querySelector<HTMLElement>('main');
				if (opener?.isConnected) opener.focus();
				else {
					const target = main();
					if (target) target.tabIndex = -1;
					target?.focus();
				}
			}
		};
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && !event.defaultPrevented) {
			event.preventDefault();
			event.stopPropagation();
			onClose();
			return;
		}
		if (event.key !== 'Tab') return;
		const items = focusable();
		const first = items[0];
		const last = items[items.length - 1];
		const active = document.activeElement;
		const outside = !items.includes(active as HTMLElement);
		if (event.shiftKey ? active === first || outside : active === last || outside) {
			event.preventDefault();
			(event.shiftKey ? last : first)?.focus();
		}
	}

	function handleCancel(event: Event) {
		event.preventDefault();
		onClose();
	}

	function handleClick(event: MouseEvent) {
		if (closeOnBackdrop && event.target === dialog) onClose();
	}
</script>

<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
<dialog
	use:modal
	class="app-dialog"
	aria-label={label}
	aria-modal="true"
	tabindex="-1"
	on:keydown={handleKeydown}
	on:cancel={handleCancel}
	on:click={handleClick}
>
	<slot />
</dialog>

<style>
	.app-dialog {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: max(var(--spacing-md), env(safe-area-inset-top))
			max(var(--spacing-md), env(safe-area-inset-right))
			max(var(--spacing-md), env(safe-area-inset-bottom))
			max(var(--spacing-md), env(safe-area-inset-left));
		border: 0;
		border-radius: 0;
		background: var(--color-overlay);
		box-shadow: none;
		display: flex;
		overflow-y: auto;
		overscroll-behavior: contain;
		z-index: 1000;
	}

	/* Centres the panel, and keeps the top of a tall one reachable. */
	.app-dialog > :global(*) {
		margin: auto;
	}
</style>
