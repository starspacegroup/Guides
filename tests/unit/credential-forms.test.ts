import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { fieldName } from '$lib/utils/form-fields';
import Login from '../../src/routes/auth/login/+page.svelte';
import Signup from '../../src/routes/auth/signup/+page.svelte';
import Setup from '../../src/routes/setup/+page.svelte';

const read = (path: string) => readFileSync(path, 'utf8');
const data = (github: boolean, discord: boolean) =>
	({ configuredProviders: { github, discord } }) as any;

describe('credential forms', () => {
	it('setup posts, and every field carries the site prefix', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('{}'))
		);
		const { container } = render(Setup);
		expect(container.querySelector('form')?.getAttribute('method')).toBe('POST');
		const inputs = [...container.querySelectorAll('input')];
		expect(inputs).toHaveLength(4);
		for (const input of inputs) {
			expect(input.name).toMatch(/^guides-/);
			expect(input.id).toBe(input.name);
			expect(container.querySelector(`label[for="${input.id}"]`)).not.toBeNull();
		}
		expect(fieldName('x')).toBe('guides-x');
	});

	it('no credential page hard-codes an id, name or for', () => {
		for (const path of [
			'src/routes/setup/+page.svelte',
			'src/routes/admin/ai-keys/+page.svelte',
			'src/routes/admin/auth-keys/+page.svelte'
		]) {
			const source = read(path);
			for (const tag of source.match(/<(?:input|label|select)\b(?:[^>{]|\{[^}]*\})*>/g) ?? []) {
				expect(tag, path).not.toMatch(/\s(?:id|name|for)="/);
			}
		}
	});

	it.each(['ai-keys', 'auth-keys'])('the %s key form posts', (page) => {
		const source = read(`src/routes/admin/${page}/+page.svelte`);
		expect(source).toMatch(/<form\s+method="POST"[^>]*on:submit\|preventDefault=\{saveKey\}/);
		expect(source).toContain('autocomplete="off"');
	});
});

describe('sign-in pages offer only what works', () => {
	it.each([
		['login', Login],
		['signup', Signup]
	])('%s has provider links and no form', (_name, Page: any) => {
		const { container } = render(Page, { data: data(true, true) });
		expect(container.querySelector('form, input')).toBeNull();
		expect(screen.getByRole('link', { name: /github/i }).getAttribute('href')).toBe(
			'/api/auth/github'
		);
		expect(screen.getByRole('link', { name: /discord/i }).getAttribute('href')).toBe(
			'/api/auth/discord'
		);
		expect(container.textContent).not.toMatch(/google/i);
	});

	it('shows only configured providers, and says when there are none', () => {
		const { unmount } = render(Signup, { data: data(false, true) });
		expect(screen.queryByRole('link', { name: /github/i })).toBeNull();
		unmount();
		render(Signup, { data: data(false, false) });
		expect(screen.getByText(/no .*configured/i)).toBeTruthy();
	});
});
