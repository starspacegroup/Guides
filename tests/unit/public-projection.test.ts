import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { publicContentType, publicItem, publicTag } from '$lib/server/public-content';
import { createContentItem, syncContentTypes } from '$lib/services/cms';
import { load as listLoad } from '../../src/routes/[contentType]/+page.server';
import { load as itemLoad } from '../../src/routes/[contentType]/[slug]/+page.server';
import { GET as markdown } from '../../src/routes/[contentType]/[slug].md/+server';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

describe.skipIf(!sqliteAvailable)('what a visitor receives', () => {
	it('has no author, no internal field and no draft, on every path', async () => {
		const DB = createSqliteD1();
		await syncContentTypes(DB);
		await DB.prepare("INSERT INTO users (id, email) VALUES ('AUTHOR-ID', 'a@x.test')").run();
		const make = (title: string, status: 'published' | 'draft') =>
			createContentItem(DB, {
				contentTypeSlug: 'cloudflare',
				title,
				status,
				fields: { excerpt: 'short', body: 'long text', internal_note: 'NOTE' },
				authorId: 'AUTHOR-ID'
			});
		await make('Open guide', 'published');
		await make('Hidden guide', 'draft');
		const event = (slug = '') =>
			({
				platform: { env: { DB } },
				locals: {},
				params: { contentType: 'cloudflare', slug },
				url: new URL('https://x.test/cloudflare?search=guide')
			}) as any;

		// `__data.json` is the serialized load, so checking the load checks it too.
		const listed = (await listLoad(event())) as any;
		const opened = (await itemLoad(event('open-guide'))) as any;
		const source = await (await markdown(event('open-guide'))).text();
		for (const text of [JSON.stringify(listed), JSON.stringify(opened), source]) {
			expect(text).not.toMatch(/AUTHOR-ID|authorId|NOTE|submissionPolicy|Hidden/);
		}
		expect(listed.items.map((item: any) => item.title)).toEqual(['Open guide']);
		expect(listed.items[0].fields).toEqual({ excerpt: 'short' });
		expect(opened.item).toMatchObject({ title: 'Open guide', fields: { body: 'long text' } });
		for (const get of [itemLoad, markdown]) {
			await expect((async () => get(event('hidden-guide')))()).rejects.toMatchObject({
				status: 404
			});
		}
	});
});

describe('a field added to the record does not reach a visitor', () => {
	it('for any extra property', () => {
		fc.assert(
			fc.property(fc.string({ minLength: 1 }), (key) => {
				const extra = { [`x_${key}`]: 'LEAK' };
				const type = publicContentType({
					slug: 's',
					fields: [{ name: 'body', label: 'Body', type: 'richtext', ...extra }],
					settings: { itemTemplate: 'blog-item', ...extra },
					...extra
				} as any);
				const item = publicItem(
					{ slug: 'i', fields: { body: 'ok', ...extra }, ...extra } as any,
					type
				);
				expect(JSON.stringify([type, item, publicTag(extra as any)])).not.toContain('LEAK');
				expect(item.fields.body).toBe('ok');
			})
		);
	});
});
