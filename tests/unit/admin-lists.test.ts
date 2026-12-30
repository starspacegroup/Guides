import { cleanup, fireEvent, render, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CmsList from '../../src/routes/admin/cms/[type]/+page.svelte';
import Users from '../../src/routes/admin/users/+page.svelte';

const nav = vi.hoisted(() => ({ goto: vi.fn() }));
vi.mock('$app/navigation', () => ({ goto: nav.goto }));

const item = (id: string, title: string) => ({ id, title, slug: id, status: 'draft', fields: {} });
const data = (extra: Record<string, unknown> = {}) => ({
	contentType: { id: 't', slug: 'faq', name: 'FAQs', fields: [], settings: {} },
	items: [item('a', 'First page row')],
	tags: [],
	totalItems: 40,
	totalPages: 2,
	currentPage: 1,
	filters: { status: '', search: '' },
	...extra
});

beforeEach(() => {
	vi.useFakeTimers();
	nav.goto.mockReset();
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('content list', () => {
	it('shows the rows of the page the router loaded', async () => {
		const view = render(CmsList, { props: { data: data() as any } });
		view.component.$set({
			data: data({ items: [item('b', 'Second page row')], currentPage: 2 }) as any
		});
		await tick();
		expect(view.container.textContent).toContain('Second page row');
		expect(view.container.textContent).not.toContain('First page row');
	});

	it('puts search and status in the URL, encoded, back on page one', async () => {
		const view = render(CmsList, { props: { data: data({ currentPage: 2 }) as any } });
		const search = view.getByRole('textbox', { name: 'Search faqs' });
		await fireEvent.input(search, { target: { value: 'a&b #1' } });
		await vi.advanceTimersByTimeAsync(300);
		expect(nav.goto).toHaveBeenLastCalledWith('/admin/cms/faq?search=a%26b+%231', {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
		const status = (view.getByRole('combobox', { name: 'Filter by status' }) as HTMLSelectElement);
		status.querySelector<HTMLOptionElement>('[value="published"]')!.selected = true;
		await fireEvent.change(status);
		await vi.advanceTimersByTimeAsync(0);
		expect(nav.goto.mock.lastCall![0]).toBe('/admin/cms/faq?status=published&search=a%26b+%231');
	});

	it('encodes the filters in page links', () => {
		const view = render(CmsList, {
			props: { data: data({ filters: { status: 'draft', search: 'a&b' } }) as any }
		});
		expect(view.getByRole('link', { name: 'Page 2' }).getAttribute('href')).toBe(
			'/admin/cms/faq?status=draft&search=a%26b&page=2'
		);
	});

	it('goes to the last page when asked for one past the end', async () => {
		render(CmsList, { props: { data: data({ items: [], currentPage: 9 }) as any } });
		await tick();
		expect(nav.goto.mock.lastCall![0]).toBe('/admin/cms/faq?page=2');
	});

	it('offers a sign-in link when a save finds the session ended', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
		const view = render(CmsList, { props: { data: data() as any } });
		await fireEvent.click(view.getByRole('button', { name: 'Delete' }));
		await fireEvent.click(within(view.getByRole('dialog', { name: 'Confirm deletion' })).getByRole('button', {
				name: 'Delete'
			}));
		await vi.advanceTimersByTimeAsync(0);
		const link = view.getByRole('link', { name: /sign in/i });
		expect(link).toBeTruthy();
		expect(link!.getAttribute('target')).toBe('_blank');
	});
});

describe('user search', () => {
	it('shows only the answer to the newest search', async () => {
		const pending: Record<string, (r: Response) => void> = {};
		vi.stubGlobal(
			'fetch',
			vi.fn((url: string) => new Promise<Response>((done) => (pending[url] = done)))
		);
		const view = render(Users, { props: { data: { users: [], user: { id: 'me' } } as any } });
		const box = view.getByRole('textbox', { name: 'Invite GitHub User' });
		const answer = (q: string, login: string) =>
			pending[`/api/admin/users/search?q=${q}`](
				new Response(JSON.stringify({ users: [{ id: 1, login, avatar_url: '' }] }))
			);
		await fireEvent.input(box, { target: { value: 'ann' } });
		await vi.advanceTimersByTimeAsync(300);
		await fireEvent.input(box, { target: { value: 'anna' } });
		await vi.advanceTimersByTimeAsync(300);
		answer('anna', 'anna-new');
		await vi.advanceTimersByTimeAsync(0);
		answer('ann', 'ann-old');
		await vi.advanceTimersByTimeAsync(0);
		expect(view.container.textContent).toContain('anna-new');
		expect(view.container.textContent).not.toContain('ann-old');
	});

	it('shows the rows the router loaded again', async () => {
		const view = render(Users, { props: { data: { users: [], user: { id: 'me' } } as any } });
		view.component.$set({
			data: {
				users: [{ id: 'me', name: 'Loaded Later', email: 'l@x', created_at: '2026-01-01' }],
				user: { id: 'me' }
			} as any
		});
		await tick();
		expect(view.container.textContent).toContain('Loaded Later');
		expect(view.container.textContent).toContain('This is your account');
	});
});
