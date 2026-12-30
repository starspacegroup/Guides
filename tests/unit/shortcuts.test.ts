import { afterEach, describe, expect, it } from 'vitest';
import {
	SHORTCUTS,
	hasOpenOverlay,
	isEditableTarget,
	isMacPlatform,
	matchShortcut,
	shortcutLabel
} from '../../src/lib/stores/shortcuts';

function key(init: KeyboardEventInit & { key: string }, target?: Element) {
	const event = new KeyboardEvent('keydown', { cancelable: true, ...init });
	if (target) Object.defineProperty(event, 'target', { value: target });
	return event;
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('shortcut registry', () => {
	it('lists each shortcut once', () => {
		expect(SHORTCUTS.map((s) => s.id)).toEqual(['palette', 'palette-alt', 'palette-escape']);
	});

	it('matches Ctrl/Cmd+K and Ctrl/Cmd+Shift+P', () => {
		expect(matchShortcut(key({ key: 'k', ctrlKey: true }))?.id).toBe('palette');
		expect(matchShortcut(key({ key: 'k', metaKey: true }))?.id).toBe('palette');
		expect(matchShortcut(key({ key: 'P', ctrlKey: true, shiftKey: true }))?.id).toBe('palette-alt');
	});

	it('leaves Ctrl+Shift+K, Alt chords and plain letters to the browser', () => {
		expect(matchShortcut(key({ key: 'K', ctrlKey: true, shiftKey: true }))).toBeNull();
		expect(matchShortcut(key({ key: 'k', ctrlKey: true, altKey: true }))).toBeNull();
		expect(matchShortcut(key({ key: 'k' }))).toBeNull();
		expect(matchShortcut(key({ key: 'p', ctrlKey: true }))).toBeNull();
	});

	it('ignores handled and repeated events', () => {
		const handled = key({ key: 'k', ctrlKey: true });
		handled.preventDefault();
		expect(matchShortcut(handled)).toBeNull();
		expect(matchShortcut(key({ key: 'k', ctrlKey: true, repeat: true }))).toBeNull();
	});

	it('ignores editable targets, except inside the palette itself', () => {
		for (const html of [
			'<input>',
			'<textarea></textarea>',
			'<select></select>',
			'<div contenteditable="true"><b id="t">x</b></div>'
		]) {
			document.body.innerHTML = html;
			const el = document.querySelector('#t') ?? document.body.firstElementChild!;
			expect(isEditableTarget(el)).toBe(true);
			expect(matchShortcut(key({ key: 'k', ctrlKey: true }, el))).toBeNull();
		}
		document.body.innerHTML = '<div data-command-palette><input></div>';
		const own = document.querySelector('input')!;
		expect(matchShortcut(key({ key: 'k', ctrlKey: true }, own))?.id).toBe('palette');
		expect(isEditableTarget(null)).toBe(false);
		document.body.innerHTML = '<input type="checkbox">';
		expect(isEditableTarget(document.querySelector('input'))).toBe(false);
	});

	it('sees open menus and dialogs', () => {
		for (const html of [
			'<dialog open></dialog>',
			'<div role="dialog"></div>',
			'<div role="menu"></div>',
			'<button aria-expanded="true"></button>'
		]) {
			document.body.innerHTML = html;
			expect(hasOpenOverlay(document)).toBe(true);
		}
		document.body.innerHTML = '<dialog></dialog><button aria-expanded="false"></button>';
		expect(hasOpenOverlay(document)).toBe(false);
	});

	it('labels shortcuts for the platform', () => {
		expect(shortcutLabel('palette', true)).toBe('⌘K');
		expect(shortcutLabel('palette', false)).toBe('Ctrl+K');
		expect(shortcutLabel('palette-alt', true)).toBe('⌘⇧P');
		expect(shortcutLabel('palette-alt', false)).toBe('Ctrl+Shift+P');
		expect(shortcutLabel('palette-escape', false)).toBe('Esc');
		expect(isMacPlatform({ platform: 'MacIntel' })).toBe(true);
		expect(isMacPlatform({ platform: 'iPhone' })).toBe(true);
		expect(isMacPlatform({ platform: 'Linux x86_64' })).toBe(false);
		expect(isMacPlatform(undefined)).toBe(false);
	});
});
