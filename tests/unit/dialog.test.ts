import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DialogHarness from '../fixtures/DialogHarness.svelte';

vi.mock('svelte', async () => ({
	...(await vi.importActual<object>('../../node_modules/svelte/src/runtime/index.js'))
}));

afterEach(() => {
	cleanup();
	document.body.innerHTML = '';
});

async function openOne(props: Record<string, unknown> = {}) {
	const opener = document.body.appendChild(document.createElement('button'));
	opener.focus();
	const onClose = vi.fn();
	const view = render(DialogHarness, { props: { onClose, ...props } });
	await tick();
	await tick();
	const dialog = view.container.querySelector('dialog')!;
	const byId = (id: string) => view.container.querySelector(`#${id}`) as HTMLElement;
	return { ...view, dialog, byId, onClose, opener };
}

describe('Dialog', () => {
	it('is a named modal that takes focus and locks page scroll, then gives both back', async () => {
		const d = await openOne();
		expect(d.dialog.getAttribute('aria-label')).toBe('Edit thing');
		expect(d.dialog.hasAttribute('open')).toBe(true);
		expect(document.activeElement).toBe(d.byId('first'));
		expect(document.body.style.overflow).toBe('hidden');
		expect(document.body.style.position).toBe('fixed');
		d.unmount();
		expect(document.body.style.overflow).toBe('');
		expect(document.body.style.position).toBe('');
		expect(document.activeElement).toBe(d.opener);
	});

	it('keeps Tab and Shift+Tab inside', async () => {
		const d = await openOne();
		d.byId('last').focus();
		await fireEvent.keyDown(d.byId('last'), { key: 'Tab' });
		expect(document.activeElement).toBe(d.byId('first'));
		await fireEvent.keyDown(d.byId('first'), { key: 'Tab', shiftKey: true });
		expect(document.activeElement).toBe(d.byId('last'));
	});

	it('closes on Escape once, and tells the page the key was used', async () => {
		const d = await openOne();
		const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
		d.byId('first').dispatchEvent(escape);
		expect(escape.defaultPrevented).toBe(true);
		expect(d.onClose).toHaveBeenCalledTimes(1);
		await fireEvent(d.dialog, new Event('cancel', { cancelable: true }));
		expect(d.onClose).toHaveBeenCalledTimes(2);
	});

	it('keeps typed input on a backdrop click, unless told it has nothing to lose', async () => {
		const form = await openOne();
		await fireEvent.click(form.dialog);
		expect(form.onClose).not.toHaveBeenCalled();
		cleanup();
		const confirm = await openOne({ closeOnBackdrop: true });
		await fireEvent.click(confirm.byId('first'));
		expect(confirm.onClose).not.toHaveBeenCalled();
		await fireEvent.click(confirm.dialog);
		expect(confirm.onClose).toHaveBeenCalledTimes(1);
	});
});

describe('every admin modal uses the shared dialog', () => {
	const pages = [
		'src/routes/admin/users/+page.svelte',
		'src/routes/admin/ai-keys/+page.svelte',
		'src/routes/admin/auth-keys/+page.svelte',
		'src/routes/admin/cms/+page.svelte',
		'src/routes/admin/cms/[type]/+page.svelte',
		'src/lib/components/article-demos/ModalDialogFocusDemo.svelte'
	];
	it.each(pages)('%s', (path) => {
		const source = readFileSync(path, 'utf8');
		expect(source).toContain('<Dialog');
		expect(source).not.toMatch(/class="[\w-]*(modal-overlay|__overlay)/);
	});
});
