import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import InlineEdit from '../../src/lib/components/article-demos/InlineEditVsFormDemo.svelte';
import Badge from '../../src/lib/components/article-demos/NotificationBadgeDemo.svelte';
import Table from '../../src/lib/components/article-demos/TableSortingPaginationDemo.svelte';
import ThemeMenu from '../../src/lib/components/article-demos/ThemeToggleNextActionDemo.svelte';
import Tooltip from '../../src/lib/components/article-demos/TooltipPopoverDemo.svelte';

afterEach(() => cleanup());

const click = async (name: string) => {
	await fireEvent.click(screen.getByRole('button', { name }));
	await tick();
	await tick();
};
const escape = async (target: Element) => {
	const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
	target.dispatchEvent(event);
	await tick();
	await tick();
	return event;
};

describe('table demo', () => {
	it('marks only the sorted column, shows the direction and range, and returns to page one', async () => {
		const replace = vi.fn();
		Object.defineProperty(window.history, 'replaceState', { configurable: true, value: replace });
		const { container } = render(Table);
		const headers = () => [...container.querySelectorAll('th')];
		expect(headers()[0].getAttribute('aria-sort')).toBe('ascending');
		expect(headers()[1].hasAttribute('aria-sort')).toBe(false);
		expect(headers()[0].textContent).toContain('▲');
		expect(container.textContent).toContain('1 to 2 of 4');
		await click('Next');
		expect(container.textContent).toContain('3 to 4 of 4');
		await click('Sort by name');
		expect(container.textContent).toContain('1 to 2 of 4');
		expect(headers()[0].textContent).toContain('▼');
		expect(String(replace.mock.lastCall?.[2])).toContain('dir=desc');
	});
});

describe('inline edit demo', () => {
	it('moves focus into the field and back, and cancels on Escape', async () => {
		const { container } = render(InlineEdit);
		await click('Edit name');
		const input = container.querySelector<HTMLInputElement>('[aria-label="Display name"]')!;
		expect(document.activeElement).toBe(input);
		await fireEvent.input(input, { target: { value: 'Changed' } });
		await escape(input);
		expect(container.textContent).toContain('Mona Geller');
		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit name' }));
		await click('Edit name');
		await click('Save');
		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit name' }));
	});
});

describe('notification badge demo', () => {
	it('puts the count in the button name and announces politely only from zero or to zero', async () => {
		const { container } = render(Badge);
		const status = container.querySelector('[role="status"]')!;
		expect(status.getAttribute('aria-live')).toBe('polite');
		await click('Simulate alert');
		expect(status.textContent).toBe('');
		await click('Mark all read');
		expect(status.textContent).toBe('All notifications read');
		await click('Simulate alert');
		expect(status.textContent).toBe('New notification');
		expect(screen.getByRole('button', { name: 'Inbox, 1 unread' })).toBeTruthy();
	});
});

describe('tooltip and popover demo', () => {
	it('dismisses the tooltip with Escape without moving focus', async () => {
		render(Tooltip);
		const trigger = screen.getByRole('button', { name: 'Show tooltip help' });
		trigger.focus();
		await fireEvent.focus(trigger);
		const event = await escape(trigger);
		expect(screen.queryByRole('tooltip')).toBeNull();
		expect(document.activeElement).toBe(trigger);
		expect(event.defaultPrevented).toBe(true);
		expect((await escape(trigger)).defaultPrevented).toBe(false);
	});

	it('closes the popover on an outside click and with its close button', async () => {
		render(Tooltip);
		await click('Formatting options');
		await fireEvent.click(document.body);
		await tick();
		expect(screen.queryByRole('dialog')).toBeNull();
		await click('Formatting options');
		await click('Close');
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(document.activeElement).toBe(
			screen.getByRole('button', { name: 'Formatting options' })
		);
	});
});

describe('theme menu demo', () => {
	it('takes focus, moves with arrows, and gives focus back on Escape', async () => {
		render(ThemeMenu);
		const trigger = screen.getByRole('button', { name: 'Theme menu' });
		await click('Theme menu');
		const items = screen.getAllByRole('menuitemradio');
		expect(document.activeElement).toBe(items[2]);
		await fireEvent.keyDown(items[2], { key: 'ArrowDown' });
		expect(document.activeElement).toBe(items[0]);
		await fireEvent.keyDown(items[0], { key: 'ArrowUp' });
		expect(document.activeElement).toBe(items[2]);
		const event = await escape(items[2]);
		expect(event.defaultPrevented).toBe(true);
		expect(screen.queryByRole('menu')).toBeNull();
		expect(document.activeElement).toBe(trigger);
	});
});
