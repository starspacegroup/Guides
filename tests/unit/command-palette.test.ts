import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { themePreference } from '../../src/lib/stores/theme';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CommandPalette from '../../src/lib/components/CommandPalette.svelte';

vi.mock('svelte', async () => ({
	...(await vi.importActual<object>('../../node_modules/svelte/src/runtime/index.js'))
}));
vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const guideCollections = [
	{
		slug: 'ui',
		name: 'User Interface',
		description: '',
		href: '/ui',
		icon: 'layout',
		publishedCount: 2,
		items: [
			{ title: 'Homepage copy', href: '/ui/homepage-copy', publishedAt: null },
			{ title: 'Modal dialogs', href: '/ui/modals', publishedAt: null }
		]
	}
];

afterEach(() => {
	cleanup();
	document.body.innerHTML = '';
	document.documentElement.removeAttribute('data-theme');
});

async function setup(props: Record<string, unknown> = {}) {
	const view = render(CommandPalette, { props: { show: false, guideCollections, ...props } });
	await tick();
	const palette = () => view.container.querySelector('[data-command-palette]');
	const input = () => view.container.querySelector('input') as HTMLInputElement;
	const labels = () =>
		[...view.container.querySelectorAll('[role="option"] .command-label')].map((el) =>
			el.textContent!.replace('✓ Active', '').trim()
		);
	const open = async () => {
		view.component.$set({ show: true });
		await tick();
		await tick();
	};
	const type = async (value: string) => {
		await fireEvent.input(input(), { target: { value } });
		await tick();
	};
	const press = async (key: string, target: Element | Window = input()) => {
		await fireEvent.keyDown(target, { key });
		await tick();
	};
	return { ...view, palette, input, labels, open, type, press };
}

describe('command palette: opening with Escape', () => {
	it('opens from the page body', async () => {
		const p = await setup();
		await p.press('Escape', document.body);
		expect(p.palette()).toBeTruthy();
	});

	it('stays closed for editable targets', async () => {
		const p = await setup();
		const field = document.body.appendChild(document.createElement('textarea'));
		await p.press('Escape', field);
		expect(p.palette()).toBeNull();
	});

	it('stays closed while a menu or dialog is open, even if it closes during the event', async () => {
		const p = await setup();
		const menu = document.body.appendChild(document.createElement('div'));
		menu.setAttribute('role', 'menu');
		menu.addEventListener('keydown', () => menu.remove());
		await p.press('Escape', menu);
		expect(p.palette()).toBeNull();
	});

	it('stays closed for a handled or repeated event', async () => {
		const p = await setup();
		const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
		handled.preventDefault();
		window.dispatchEvent(handled);
		await fireEvent.keyDown(window, { key: 'Escape', repeat: true });
		await tick();
		expect(p.palette()).toBeNull();
	});
});

describe('command palette: focus and semantics', () => {
	it('is a combobox with a listbox and an active descendant', async () => {
		const p = await setup();
		await p.open();
		const input = p.input();
		expect(input.getAttribute('role')).toBe('combobox');
		expect(document.activeElement).toBe(input);
		const list = p.container.querySelector('[role="listbox"]')!;
		expect(input.getAttribute('aria-controls')).toBe(list.id);
		const first = input.getAttribute('aria-activedescendant');
		await p.press('ArrowDown');
		const next = input.getAttribute('aria-activedescendant');
		expect(next).not.toBe(first);
		expect(p.container.querySelector(`#${next}`)!.getAttribute('aria-selected')).toBe('true');
		expect(p.container.querySelector('[role="status"]')!.textContent).toMatch(/\d+ results?/);
	});

	it('scrolls the active option into view', async () => {
		const scroll = vi.fn();
		(Element.prototype as any).scrollIntoView = scroll;
		const p = await setup();
		await p.open();
		scroll.mockClear();
		await p.press('ArrowDown');
		await tick();
		expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
	});

	it('keeps Tab inside and returns focus to the opener', async () => {
		const opener = document.body.appendChild(document.createElement('button'));
		opener.focus();
		const p = await setup();
		await p.open();
		const tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
		p.input().dispatchEvent(tab);
		expect(tab.defaultPrevented).toBe(true);
		await p.press('Escape');
		expect(p.palette()).toBeNull();
		expect(document.activeElement).toBe(opener);
	});

	it('clears the query on the first Escape and closes on the second', async () => {
		const p = await setup();
		await p.open();
		await p.type('modal');
		await p.press('Escape');
		expect(p.palette()).toBeTruthy();
		expect(p.input().value).toBe('');
		await p.press('Escape');
		expect(p.palette()).toBeNull();
	});
});

describe('command palette: results', () => {
	it('ranks a label match above a description match', async () => {
		const p = await setup();
		await p.open();
		await p.type('home');
		expect(p.labels()[0]).toBe('Home');
		await p.type('modal');
		expect(p.labels()[0]).toBe('Modal dialogs');
	});

	it('says when nothing matches', async () => {
		const p = await setup();
		await p.open();
		await p.type('zzzz');
		expect(p.container.textContent).toContain('No matches for “zzzz”');
	});

	it('shows only the commands the user may use', async () => {
		const guest = await setup({ user: null });
		await guest.open();
		expect(guest.labels()).toContain('Sign In');
		expect(guest.labels()).not.toContain('Open Admin CMS');
		cleanup();

		const member = await setup({ user: { isOwner: false, isAdmin: false } });
		await member.open();
		expect(member.labels()).not.toContain('Sign In');
		expect(member.labels()).not.toContain('Open Admin CMS');
		cleanup();

		const admin = await setup({ user: { isOwner: false, isAdmin: true } });
		await admin.open();
		expect(admin.labels()).toContain('Open Admin CMS');
	});

	it('ends a theme preview when closed from outside or when the query changes', async () => {
		themePreference.set('light');
		const p = await setup();
		await p.open();
		await p.type('dark theme');
		await p.press('ArrowUp');
		expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
		await p.type('dark them');
		expect(document.documentElement.getAttribute('data-theme')).toBe('light');
		await p.press('ArrowUp');
		p.component.$set({ show: false });
		await tick();
		expect(document.documentElement.getAttribute('data-theme')).toBe('light');
	});
});
