/** The one list of global keyboard shortcuts, and the rules for when they apply. */

export type ShortcutId = 'palette' | 'palette-alt' | 'palette-escape';

interface Shortcut {
	id: ShortcutId;
	key: string;
	mod: boolean;
	shift: boolean;
	label: { mac: string; other: string };
}

export const SHORTCUTS: readonly Shortcut[] = [
	{ id: 'palette', key: 'k', mod: true, shift: false, label: { mac: '⌘K', other: 'Ctrl+K' } },
	{
		id: 'palette-alt',
		key: 'p',
		mod: true,
		shift: true,
		label: { mac: '⌘⇧P', other: 'Ctrl+Shift+P' }
	},
	{
		id: 'palette-escape',
		key: 'escape',
		mod: false,
		shift: false,
		label: { mac: 'Esc', other: 'Esc' }
	}
];

const TEXTLESS_INPUTS = new Set(['button', 'checkbox', 'radio', 'range', 'reset', 'submit']);

export function isEditableTarget(target: EventTarget | null | undefined): boolean {
	if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
	if (target instanceof HTMLInputElement) return !TEXTLESS_INPUTS.has(target.type);
	return (
		target.closest('textarea, select, [contenteditable]:not([contenteditable="false"])') !== null
	);
}

/** An open dialog, menu, popover or disclosure owns Escape. */
export function hasOpenOverlay(doc: Document): boolean {
	return (
		doc.querySelector(
			'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [aria-expanded="true"]'
		) !== null
	);
}

interface KeyLike {
	key: string;
	ctrlKey?: boolean;
	metaKey?: boolean;
	shiftKey?: boolean;
	altKey?: boolean;
	repeat?: boolean;
	defaultPrevented?: boolean;
	target?: EventTarget | null;
}

/** The shortcut this key press means, or null when the page or browser should keep it. */
export function matchShortcut(event: KeyLike): Shortcut | null {
	if (event.defaultPrevented || event.repeat || event.altKey) return null;
	const key = event.key.toLowerCase();
	const mod = Boolean(event.ctrlKey || event.metaKey);
	const found = SHORTCUTS.find(
		(s) => s.key === key && s.mod === mod && s.shift === Boolean(event.shiftKey)
	);
	if (!found) return null;
	const own =
		typeof Element !== 'undefined' &&
		event.target instanceof Element &&
		event.target.closest('[data-command-palette]') !== null;
	return !own && isEditableTarget(event.target) ? null : found;
}

export function isMacPlatform(nav: { platform?: string } | undefined): boolean {
	return /mac|iphone|ipad/i.test(nav?.platform ?? '');
}

export function shortcutLabel(id: ShortcutId, mac: boolean): string {
	const shortcut = SHORTCUTS.find((s) => s.id === id)!;
	return mac ? shortcut.label.mac : shortcut.label.other;
}
