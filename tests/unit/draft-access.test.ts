import { describe, expect, it } from 'vitest';
import { GET as list, POST as create } from '../../src/routes/api/cms/[type]/+server';
import { GET as item } from '../../src/routes/api/cms/[type]/[id]/+server';
import { GET as tags } from '../../src/routes/api/cms/[type]/tags/+server';
import { syncContentTypes } from '$lib/services/cms';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const member = { id: 'm', login: 'm', email: 'm@x.test', isOwner: false, isAdmin: false };
const admin = { ...member, id: 'a', isAdmin: true };

/** These endpoints return drafts, so being signed in is not enough. */
describe.skipIf(!sqliteAvailable)('drafts are for admins', () => {
	async function setup() {
		const DB = createSqliteD1();
		await syncContentTypes(DB);
		await DB.prepare("INSERT INTO users (id, email) VALUES ('a', 'a@x.test')").run();
		const event = (user: unknown, id = '') =>
			({
				platform: { env: { DB } },
				locals: { user },
				params: { type: 'cloudflare', id },
				url: new URL('https://x.test/api/cms/cloudflare?status=draft'),
				request: new Request('https://x.test', {
					method: 'POST',
					body: JSON.stringify({ title: 'Secret plan', status: 'draft', fields: { body: 'x', excerpt: 'x' } })
				})
			}) as any;
		const { item: draft } = await (await create(event(admin))).json();
		return { event, draft };
	}

	it('a member gets 403, a visitor 401, an admin the draft', async () => {
		const { event, draft } = await setup();
		for (const get of [list, item, tags]) {
			await expect((async () => get(event(undefined, draft.id)))()).rejects.toMatchObject({
				status: 401
			});
			await expect((async () => get(event(member, draft.id)))()).rejects.toMatchObject({
				status: 403
			});
			expect((await get(event(admin, draft.id))).status).toBe(200);
		}
		expect(JSON.stringify(await (await list(event(admin))).json())).toContain('Secret plan');
	});
});
