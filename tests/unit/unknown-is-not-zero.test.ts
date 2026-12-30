/** A value that did not load is a dash or a notice (reliability/say-what-actually-failed). */
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import Stats from '../../src/routes/admin/stats/+page.svelte';
import Home from '../../src/routes/+page.svelte';

const failed = {
	trafficWindow: 30,
	totals: { users: null, published: null, drafts: null },
	traffic: {
		daily: null,
		byPath: null,
		topContent: null,
		classes: null,
		referrers: null,
		countries: null,
		audience: { os: null, browsers: null, devices: null, languages: null }
	},
	usage: null
};

describe('admin stats', () => {
	it('shows dashes and says what could not be loaded', () => {
		const { container } = render(Stats, {
			props: { data: { summary: failed, windows: [30], isOwner: false, token: null } as any }
		});
		const values = [...container.querySelectorAll('dd')].map((dd) => dd.textContent);
		expect(values.length).toBeGreaterThan(0);
		expect(values.every((value) => value === '—')).toBe(true);
		expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
		expect(container.textContent).not.toContain('No views recorded yet');
		expect(container.textContent).not.toMatch(/\b0 views/);
	});
});

describe('home page', () => {
	it('shows no counts when the load failed', () => {
		const { container } = render(Home, {
			props: { data: { guideCollections: [], loadFailed: true } }
		});
		expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
		expect(container.textContent).not.toContain('0 live');
	});

	it('shows a dash for an unknown count', () => {
		const { container } = render(Home, {
			props: {
				data: {
					guideCollections: [
						{
							slug: 'a',
							name: 'A',
							description: 'd',
							href: '/a',
							icon: 'x',
							publishedCount: null,
							items: []
						}
					]
				}
			}
		});
		expect(container.textContent).toContain('— published guides');
		expect(container.textContent).not.toContain('0 published');
	});
});
