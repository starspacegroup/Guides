import { describe, expect, it, vi } from 'vitest';
import { keepOldAddress } from '../../src/lib/server/moved-guides';
import { getRedirectByFromPath } from '../../src/lib/server/redirects';
import { listRevisions, recordRevision, REVISIONS_KEPT } from '../../src/lib/server/revisions';
import { actions, load } from '../../src/routes/admin/cms/[type]/[item]/history/+page.server';
import { PUT } from '../../src/routes/api/cms/[type]/[id]/+server';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const admin = { user: { id: 'u1', isAdmin: true } };

async function seeded() {
	const db = createSqliteD1();
	await db.prepare("INSERT INTO users (id, email, name) VALUES ('u1', 'a@b.test', 'Ada')").run();
	const row = await db
		.prepare(
			`SELECT i.id, i.slug, i.title, t.slug AS type FROM content_items i
			 JOIN content_types t ON t.id = i.content_type_id WHERE i.status = 'published' LIMIT 1`
		)
		.first<{ id: string; slug: string; title: string; type: string }>();
	return { db, row: row! };
}

const save = (db: unknown, row: { id: string; type: string }, body: unknown) =>
	PUT({
		platform: { env: { DB: db } },
		locals: admin,
		params: { id: row.id, type: row.type },
		request: new Request('https://x.test', { method: 'PUT', body: JSON.stringify(body) })
	} as any);

const history = (db: unknown, row: { id: string; type: string }) => ({
	platform: { env: { DB: db } },
	locals: admin,
	cookies: { get: () => undefined },
	params: { item: row.id, type: row.type }
});

const restore = (db: unknown, row: { id: string; type: string }, revision: string) => {
	const body = new FormData();
	body.set('revision', revision);
	return (actions.restore as (event: unknown) => Promise<any>)({
		...history(db, row),
		request: new Request('https://x.test', { method: 'POST', body })
	});
};

describe.skipIf(!sqliteAvailable)('guide history', () => {
	it('keeps the old text on save, redirects the old address, and restores', async () => {
		const { db, row } = await seeded();
		await save(db, row, { title: 'Renamed', slug: 'renamed' });

		const [revision] = await listRevisions(db, row.id);
		expect(revision.snapshot.title).toBe(row.title);
		expect(revision.editor).toBe('Ada');
		const moved = await getRedirectByFromPath(db, `/${row.type}/${row.slug}`);
		expect(moved?.toPath).toBe(`/${row.type}/renamed`);

		expect((await restore(db, row, revision.id)).message).toContain('Restored version 1');
		const data = (await load(history(db, row) as any)) as any;
		expect(data.item.title).toBe(row.title);
		expect(data.revisions).toHaveLength(2);
		// The address is live again, so nothing redirects away from it.
		expect(await getRedirectByFromPath(db, `/${row.type}/${row.slug}`)).toBeNull();
		expect((await getRedirectByFromPath(db, `/${row.type}/renamed`))?.toPath).toBe(
			`/${row.type}/${row.slug}`
		);
		expect((await restore(db, row, 'nope')).status).toBe(404);
	});

	it('keeps only the newest versions', async () => {
		const { db, row } = await seeded();
		const stored = await db
			.prepare('SELECT * FROM content_items WHERE id = ?')
			.bind(row.id)
			.first<any>();
		for (let i = 0; i < REVISIONS_KEPT + 3; i++) await recordRevision(db, stored, 'u1');
		const revisions = await listRevisions(db, row.id);
		expect(revisions).toHaveLength(REVISIONS_KEPT);
		expect(revisions[0].number).toBe(REVISIONS_KEPT + 3);
	});

	it('refuses non-admins, unknown guides and a missing database', async () => {
		const { db, row } = await seeded();
		await expect(load({ ...history(db, row), locals: {} } as any)).rejects.toMatchObject({
			status: 401
		});
		await expect(load(history(db, { id: 'nope', type: row.type }) as any)).rejects.toMatchObject({
			status: 404
		});
		await expect(load({ ...history(db, row), platform: {} } as any)).rejects.toMatchObject({
			status: 503
		});
	});

	it('never fails a save when history or redirects cannot be written', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = {
			prepare: () => {
				throw new Error('no table');
			}
		} as any;
		await expect(
			recordRevision(broken, { id: 'x', fields: '{' } as any, null)
		).resolves.toBeUndefined();
		const type = { slug: 's', settings: {} } as any;
		await expect(
			keepOldAddress(broken, type, { slug: 'a', status: 'published' }, { slug: 'b' })
		).resolves.toBeUndefined();
	});
});
