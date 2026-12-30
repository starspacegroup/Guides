import { describe, it, expect } from 'vitest';
import { GET } from '../../src/routes/robots.txt/+server';

const fetchRobots = async () => (await GET({} as never)).text();

describe('GET /robots.txt', () => {
	it('lists the sitemap at the canonical origin', async () => {
		expect(await fetchRobots()).toContain(
			'Sitemap: https://guides.starspace.group/sitemap.xml'
		);
	});

	it('keeps private surfaces disallowed', async () => {
		const robots = await fetchRobots();
		for (const path of ['/admin/', '/api/', '/auth/', '/profile', '/reset', '/setup']) {
			expect(robots).toContain(`Disallow: ${path}`);
		}
	});

	it('does not block the public site', async () => {
		const robots = await fetchRobots();
		expect(robots).toContain('Allow: /');
		expect(robots).not.toMatch(/^Disallow:\s*\/\s*$/m);
	});
});
