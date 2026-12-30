import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGuideFile } from '$lib/cms/guideSeed';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const UPDATE = '0023_update_preview_binding_guides.sql';
const files = readdirSync('migrations')
	.filter((file) => /^\d{4}_.*\.sql$/.test(file))
	.sort();
const before = files.slice(0, files.indexOf(UPDATE));
const guides = [
	'01-bind-your-own-d1-and-kv.md',
	'03-preview-builds-must-not-migrate-production.md'
].map((name) => {
	const path = `content/guides/cloudflare/${name}`;
	return parseGuideFile(path, readFileSync(path, 'utf8'));
});

describe.skipIf(!sqliteAvailable)('the corrected preview-binding guides', () => {
	const body = async (db: ReturnType<typeof createSqliteD1>, slug: string) =>
		(await db
			.prepare("SELECT json_extract(fields, '$.body') AS body FROM content_items WHERE slug = ?")
			.bind(slug)
			.first<{ body: string }>())!.body;
	const apply = (db: ReturnType<typeof createSqliteD1>) =>
		db.exec(readFileSync(`migrations/${UPDATE}`, 'utf8'));

	it('reach the live rows', async () => {
		const db = createSqliteD1(before);
		for (const guide of guides) expect(await body(db, guide.slug)).not.toContain('[env.preview]');
		await apply(db);
		for (const guide of guides) expect(await body(db, guide.slug)).toBe(guide.body);
	});

	it('never overwrite an edit made in the CMS', async () => {
		const db = createSqliteD1(before);
		const [edited, other] = guides;
		await db
			.prepare(
				"UPDATE content_items SET fields = json_set(fields, '$.body', 'edited') WHERE slug = ?"
			)
			.bind(edited.slug)
			.run();
		await apply(db);
		expect(await body(db, edited.slug)).toBe('edited');
		expect(await body(db, other.slug)).toBe(other.body);
	});
});
