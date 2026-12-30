import { describe, expect, it, vi } from 'vitest';
import { auditAround } from '$lib/server/audit';
import { load as auditLoad } from '../../src/routes/admin/audit/+page.server';
import { load as historyLoad } from '../../src/routes/admin/cms/[type]/[item]/history/+page.server';
import { createContentItem, syncContentTypes } from '$lib/services/cms';
import { recordRevision } from '$lib/server/revisions';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const user = (isOwner: boolean) => ({
	id: 'u',
	login: 'octocat',
	email: 'o@x.test',
	isAdmin: true,
	isOwner
});

describe.skipIf(!sqliteAvailable)('names stay masked until the owner reveals them', () => {
	async function setup() {
		const DB = createSqliteD1();
		await syncContentTypes(DB);
		await DB.prepare(
			"INSERT INTO users (id, email, name) VALUES ('u', 'o@x.test', 'Grace Hopper')"
		).run();
		const item = (await createContentItem(DB, {
			contentTypeSlug: 'cloudflare',
			title: 'T',
			fields: {}
		}))!;
		const stored = await DB.prepare('SELECT * FROM content_items WHERE id = ?')
			.bind(item.id)
			.first<any>();
		await recordRevision(DB, stored, 'u');
		const event = (isOwner: boolean, reveal: boolean) =>
			({
				locals: { user: user(isOwner) },
				platform: { env: { DB } },
				params: { type: 'cloudflare', item: item.id },
				url: new URL('https://x.test/admin/audit'),
				cookies: { get: () => (reveal ? '1' : undefined) }
			}) as any;
		return { DB, event };
	}

	async function toggle(DB: unknown, reveal: boolean) {
		await auditAround(
			{
				request: new Request('https://x.test', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ reveal })
				}),
				route: { id: '/api/admin/pii-reveal' },
				url: new URL('https://x.test/api/admin/pii-reveal'),
				params: {},
				locals: { user: user(true) },
				platform: { env: { DB } }
			} as any,
			async () => new Response('{}')
		);
	}

	it('in the guide history', async () => {
		const { event } = await setup();
		const editor = async (isOwner: boolean, reveal: boolean) =>
			((await historyLoad(event(isOwner, reveal))) as any).revisions[0].editor;
		expect(await editor(true, false)).not.toMatch(/Grace|Hopper/);
		expect(await editor(false, true)).not.toMatch(/Grace|Hopper/);
		expect(await editor(true, true)).toBe('Grace Hopper');
	});

	it('in the audit log, which also names each switch correctly', async () => {
		const { DB, event } = await setup();
		await toggle(DB, true);
		await toggle(DB, false);
		const masked = (await auditLoad(event(true, false))) as any;
		expect(JSON.stringify(masked)).not.toContain('octocat');
		const { rows } = (await auditLoad(event(true, true))) as any;
		expect(rows.map((row: any) => [row.action, row.summary, row.actor])).toEqual([
			['user.pii_hide', 'Turned personal data masking back on', 'octocat'],
			['user.pii_reveal', 'Turned on the display of personal data', 'octocat']
		]);
	});
});

it('an unknown reveal body is logged as a reveal, never as a hide', async () => {
	const rows: unknown[][] = [];
	const DB = {
		prepare: () => ({
			bind: (...values: unknown[]) => ({ run: async () => void rows.push(values) })
		})
	};
	await auditAround(
		{
			request: new Request('https://x.test', { method: 'POST', body: '{"reveal":true}' }),
			route: { id: '/api/admin/pii-reveal' },
			url: new URL('https://x.test'),
			params: {},
			locals: { user: user(true) },
			platform: { env: { DB } }
		} as any,
		vi.fn(async () => new Response('{}'))
	);
	expect(rows[0]).toContain('user.pii_reveal');
});
