import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { guideJsonLdTag } from '../../src/lib/utils/seo';
import { GET as favicon } from '../../src/routes/favicon.ico/+server';
import { GET as markdown } from '../../src/routes/[contentType]/[slug].md/+server';
import { GET as llms } from '../../src/routes/llms.txt/+server';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const guide = { title: 'T', sectionName: 'S', sectionPath: '/s', path: '/s/t' };

describe('guide JSON-LD', () => {
	it('can never be closed by text from the database', () => {
		fc.assert(
			fc.property(fc.string(), (text) => {
				const tag = guideJsonLdTag({ ...guide, title: `${text}</script>`, description: text });
				expect(tag.split('</script>')).toHaveLength(2);
			})
		);
	});

	it('describes the article and its breadcrumb', () => {
		const tag = guideJsonLdTag({
			...guide,
			publishedAt: '2026-01-01T00:00:00Z',
			updatedAt: '2026-01-02T00:00:00Z'
		});
		const json = JSON.parse(tag.slice(tag.indexOf('>') + 1, tag.lastIndexOf('<')));
		expect(json['@graph'][0].dateModified).toBe('2026-01-02T00:00:00Z');
		expect(json['@graph'][1].itemListElement).toHaveLength(3);
	});
});

describe('discovery routes', () => {
	it('sends /favicon.ico to the icon', async () => {
		const response = await favicon({} as any);
		expect(response.status).toBe(301);
		expect(response.headers.get('location')).toBe('/favicon.svg');
	});

	it('answers without a database, and 503s on a broken one', async () => {
		expect(await (await llms({} as any)).text()).toContain('# Guides');
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = {
			prepare: () => {
				throw new Error('down');
			}
		};
		expect((await llms({ platform: { env: { DB: broken } } } as any)).status).toBe(503);
	});

	it.skipIf(!sqliteAvailable)('lists every published guide', async () => {
		const db = createSqliteD1();
		const body = await (await llms({ platform: { env: { DB: db } } } as any)).text();
		const count = await db
			.prepare("SELECT COUNT(*) as n FROM content_items WHERE status = 'published'")
			.first<{ n: number }>();
		expect(body.match(/^- \[/gm)).toHaveLength(count!.n);
	});

	it.skipIf(!sqliteAvailable)('links each guide as Markdown, with its summary', async () => {
		const db = createSqliteD1();
		const env = { platform: { env: { DB: db } } };
		const index = await (await llms(env as any)).text();
		const lines = index.match(/^- \[.*$/gm)!;
		for (const line of lines) expect(line).toMatch(/\]\(https:\/\/\S+\.md\): \S/);

		const res = await markdown({
			...env,
			params: { contentType: 'reliability', slug: 'never-cache-a-failure' }
		} as any);
		expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
		expect(res.headers.get('x-robots-tag')).toBe('noindex');
		const text = await res.text();
		expect(text).toMatch(/^# Never Cache a Failure\n\n> /);
		expect(text).toContain('## Rule');
	});

	it.skipIf(!sqliteAvailable)('answers 404 for anything not published and public', async () => {
		const db = createSqliteD1();
		const get = (contentType: string, slug: string) =>
			markdown({ platform: { env: { DB: db } }, params: { contentType, slug } } as any);
		await expect(get('nope', 'x')).rejects.toMatchObject({ status: 404 });
		await expect(get('reliability', 'nope')).rejects.toMatchObject({ status: 404 });
		await db.prepare("UPDATE content_items SET status = 'draft'").run();
		await expect(get('reliability', 'never-cache-a-failure')).rejects.toMatchObject({
			status: 404
		});
	});

	it('answers 500 for a guide when there is no database', async () => {
		await expect(markdown({ params: {} } as any)).rejects.toMatchObject({ status: 500 });
	});
});
