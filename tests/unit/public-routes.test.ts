/** Every page is either advertised or deliberately left out. */
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTENT_PAGES, isPrivatePath, PUBLIC_PAGES } from '../../src/lib/utils/public-routes';

const routes = readdirSync(resolve(process.cwd(), 'src/routes'), { recursive: true })
	.map(String)
	.filter((file) => /(^|\/)\+page(@[^/]*)?\.svelte$/.test(file))
	// A (group) folder is not part of the address.
	.map((file) => `/${file.split('/').slice(0, -1).filter((part) => !part.startsWith('(')).join('/')}`);

const registered: readonly string[] = [...PUBLIC_PAGES, ...CONTENT_PAGES];

describe('public route registry', () => {
	it('knows every page in src/routes', () => {
		expect(routes).toContain('/');
		expect(routes.filter((route) => !registered.includes(route) && !isPrivatePath(route))).toEqual(
			[]
		);
	});

	it('registers no page that does not exist or is excluded', () => {
		expect(registered.filter((route) => !routes.includes(route))).toEqual([]);
		expect(registered.filter(isPrivatePath)).toEqual([]);
	});
});
