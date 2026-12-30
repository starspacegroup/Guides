import fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { finalizeOAuthLogin } from '$lib/server/oauth-finalization';
import { mergeAccounts } from '$lib/services/account-merge';
import { createSession, findValidSession } from '$lib/utils/db';
import { PATCH } from '../../src/routes/api/admin/users/[id]/+server';
import { createFakeKV } from '../helpers/fake-kv';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const SCHEMA = [
	'0001_initial_schema.sql',
	'0002_cms_tables.sql',
	'0003_content_type_management.sql',
	'0004_guides_foundation.sql',
	'0016_user_email_verified_last_login.sql'
];

const addUser = (db: any, id: string, isAdmin = 0) =>
	db
		.prepare('INSERT INTO users (id, email, is_admin) VALUES (?, ?, ?)')
		.bind(id, `${id}@x.test`, isAdmin)
		.run();

describe.skipIf(!sqliteAvailable)('sessions end when rights change', () => {
	let DB: ReturnType<typeof createSqliteD1>;
	beforeEach(async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		vi.spyOn(console, 'error').mockImplementation(() => {});
		DB = createSqliteD1(SCHEMA);
		await addUser(DB, 'ann', 1);
		await addUser(DB, 'bob');
	});
	const alive = async (token: string) => (await findValidSession(DB, token)) !== null;
	const patch = (isAdmin: boolean, db: unknown = DB) =>
		PATCH({
			platform: { env: { DB: db, KV: createFakeKV() } },
			locals: { user: { id: 'owner', isOwner: true } },
			params: { id: 'ann' },
			request: new Request('https://x.test', { method: 'PATCH', body: JSON.stringify({ isAdmin }) })
		} as any);

	it('a role change signs that user out, and only that user', async () => {
		const ann = await createSession(DB, 'ann');
		const bob = await createSession(DB, 'bob');
		await patch(false);
		expect(await alive(ann.token)).toBe(false);
		expect(await alive(bob.token)).toBe(true);
	});

	it('neither half happens without the other', async () => {
		const ann = await createSession(DB, 'ann');
		await DB.exec(
			"CREATE TRIGGER no_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'no'); END"
		);
		await expect(patch(false)).rejects.toMatchObject({ status: 500 });
		expect(await alive(ann.token)).toBe(true);
		const row = await DB.prepare("SELECT is_admin FROM users WHERE id = 'ann'").first<any>();
		expect(row.is_admin).toBe(1);
	});

	it('a merge drops the retired account sessions, and the survivor ones if it gains admin', async () => {
		const ann = await createSession(DB, 'ann');
		const bob = await createSession(DB, 'bob');
		await mergeAccounts(DB, 'ann', 'bob');
		expect(await alive(ann.token)).toBe(false);
		expect(await alive(bob.token)).toBe(false);
	});

	const finalize = (extra: Record<string, unknown> = {}, KV: unknown = createFakeKV()) =>
		finalizeOAuthLogin({
			db: DB,
			platform: { env: { DB, KV, SESSION_SECRET: 's', GITHUB_OWNER_ID: '7' } } as any,
			url: new URL('https://x.test/cb'),
			userId: 'bob',
			...extra
		});
	const sessions = async () =>
		(await DB.prepare('SELECT id FROM sessions').all<{ id: string }>()).results.map((r) => r.id);

	it('linking swaps the old session for the new one in one step', async () => {
		const old = await createSession(DB, 'bob');
		await finalize({ currentSessionToken: old.token });
		expect(await sessions()).toHaveLength(1);
		expect(await alive(old.token)).toBe(false);

		const [current] = await sessions();
		await DB.exec(
			"CREATE TRIGGER no_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'no'); END"
		);
		await expect(finalize({ currentSessionToken: old.token })).resolves.toBeDefined();
		const kept = await createSession(DB, 'bob');
		const before = (await sessions()).length;
		await expect(finalize({ currentSessionToken: kept.token })).rejects.toThrow();
		expect(await sessions()).toHaveLength(before);
		expect(await sessions()).toContain(current);
	});

	it('writes the first-login marker once', async () => {
		await addUser(DB, '7');
		const KV = createFakeKV();
		const put = vi.spyOn(KV, 'put');
		await finalize({ userId: '7' }, KV);
		await finalize({ userId: '7' }, KV);
		await finalize({ userId: 'bob' }, KV);
		expect(put).toHaveBeenCalledTimes(1);
		expect(KV.data.get('admin_first_login_completed')).toBe('true');
	});

	it('for any accounts, a merge loses no data, no admin right, and leaves no retired session', async () => {
		const provider = fc.constantFrom('github', 'discord');
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.boolean(),
				fc.array(provider, { maxLength: 3 }),
				fc.array(provider, { maxLength: 3 }),
				fc.nat(4),
				fc.nat(3),
				async (sourceAdmin, targetAdmin, sourceLinks, targetLinks, messages, sessionCount) => {
					const db = createSqliteD1(SCHEMA);
					await addUser(db, 'source', sourceAdmin ? 1 : 0);
					await addUser(db, 'target', targetAdmin ? 1 : 0);
					await addUser(db, 'other');
					let n = 0;
					for (const [user, links] of [
						['source', sourceLinks],
						['target', targetLinks]
					] as const) {
						for (const name of links)
							await db
								.prepare(
									'INSERT INTO oauth_accounts (id, user_id, provider, provider_account_id) VALUES (?, ?, ?, ?)'
								)
								.bind(`l${++n}`, user, name, `p${n}`)
								.run();
					}
					for (let i = 0; i < messages; i++)
						await db
							.prepare(
								"INSERT INTO chat_messages (id, user_id, role, content) VALUES (?, ?, 'user', 'x')"
							)
							.bind(`m${i}`, i % 2 ? 'source' : 'other')
							.run();
					const source = [];
					for (let i = 0; i < sessionCount; i++) source.push(await createSession(db, 'source'));
					const target = await createSession(db, 'target');
					const other = await createSession(db, 'other');

					await mergeAccounts(db, 'source', 'target');

					const count = async (sql: string) => (await db.prepare(sql).first<{ c: number }>())!.c;
					expect(await count("SELECT COUNT(*) c FROM users WHERE id = 'source'")).toBe(0);
					expect(await count('SELECT COUNT(*) c FROM oauth_accounts')).toBe(n);
					expect(
						await count("SELECT COUNT(*) c FROM oauth_accounts WHERE user_id = 'target'")
					).toBe(n);
					expect(await count('SELECT COUNT(*) c FROM chat_messages')).toBe(messages);
					expect(await count("SELECT is_admin c FROM users WHERE id = 'target'")).toBe(
						sourceAdmin || targetAdmin ? 1 : 0
					);
					expect(await count("SELECT is_admin c FROM users WHERE id = 'other'")).toBe(0);
					for (const session of source) {
						expect(await findValidSession(db, session.token)).toBeNull();
					}
					expect((await findValidSession(db, target.token)) !== null).toBe(
						targetAdmin || !sourceAdmin
					);
					expect(await findValidSession(db, other.token)).not.toBeNull();
				}
			),
			{ numRuns: 40 }
		);
	});
});
