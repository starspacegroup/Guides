import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession } from '$lib/utils/db';
import { buildDatabaseSessionCookieHeader, hashSessionToken } from '$lib/utils/session';
import { authHandler } from '../../src/hooks.server';
import { DELETE, PATCH } from '../../src/routes/api/admin/users/[id]/+server';
import { GET, POST } from '../../src/routes/api/admin/users/+server';
import { createFakeKV } from '../helpers/fake-kv';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';
import { addUser, count, earlierToday } from '../helpers/users';

const owner = { id: 'owner', isOwner: true, isAdmin: true };

describe.skipIf(!sqliteAvailable)('rights come from the database rows', () => {
	let DB: ReturnType<typeof createSqliteD1>;
	beforeEach(async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		DB = createSqliteD1();
		await addUser(DB, 'ann', 1);
		await addUser(DB, 'bob');
	});

	const env = () => ({ DB, KV: createFakeKV(), SESSION_SECRET: 'secret' });

	/** What a request carrying this session token is signed in as. */
	async function signedIn(token: string) {
		const header = await buildDatabaseSessionCookieHeader(
			token,
			new URL('https://x.test'),
			'secret'
		);
		const value = decodeURIComponent(header.split(';')[0].slice('session='.length));
		const cookies = { get: () => value, delete: vi.fn() };
		const locals: any = {};
		await authHandler({
			event: { cookies, locals, platform: { env: env() } },
			resolve: async () => new Response()
		} as any);
		return { user: locals.user, cookieDeleted: cookies.delete.mock.calls.length > 0 };
	}

	it('reads the admin flag again on every request', async () => {
		const { token } = await createSession(DB, 'ann');
		expect((await signedIn(token)).user).toMatchObject({ id: 'ann', isAdmin: true });
		await DB.prepare("UPDATE users SET is_admin = 0 WHERE id = 'ann'").run();
		expect((await signedIn(token)).user).toMatchObject({ isAdmin: false });
	});

	it('signs nobody in from a session that expired earlier today', async () => {
		const { token } = await createSession(DB, 'ann');
		await DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?')
			.bind(earlierToday(), await hashSessionToken(token))
			.run();
		expect(await signedIn(token)).toEqual({ user: undefined, cookieDeleted: true });
	});

	const call = (handler: any, extra: Record<string, unknown>) =>
		handler({
			platform: { env: env() },
			locals: { user: owner },
			cookies: { get: () => undefined },
			...extra
		});
	const json = (body: unknown) =>
		new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) });

	it('lists users with their GitHub id', async () => {
		await DB.prepare(
			"INSERT INTO oauth_accounts (id, user_id, provider, provider_account_id) VALUES ('l', 'bob', 'github', '42')"
		).run();
		const { users } = await (await call(GET, {})).json();
		expect(users.map((u: any) => u.id).sort()).toEqual(['ann', 'bob']);
		// Masked for display: '42' becomes '4*', and no id at all reads '***'.
		expect(users.find((u: any) => u.id === 'bob').github_id).toBe('4*');
		expect(users.find((u: any) => u.id === 'ann').github_id).toBe('***');
	});

	it('invites a user as a non-admin, and refuses a taken email', async () => {
		const invite = () => call(POST, { request: json({ githubLogin: 'cat', email: 'cat@x.test' }) });
		await invite();
		expect(
			await count(DB, "SELECT COUNT(*) c FROM users WHERE github_login = 'cat' AND is_admin = 0")
		).toBe(1);
		await expect(invite()).rejects.toMatchObject({ status: 400 });
	});

	it('changes and removes only the named user, and their sessions with them', async () => {
		await createSession(DB, 'ann');
		await createSession(DB, 'bob');
		await call(PATCH, { params: { id: 'bob' }, request: json({ isAdmin: true }) });
		expect(await count(DB, "SELECT is_admin c FROM users WHERE id = 'bob'")).toBe(1);
		await call(DELETE, { params: { id: 'ann' } });
		expect(await count(DB, "SELECT COUNT(*) c FROM users WHERE id = 'ann'")).toBe(0);
		expect(await count(DB, 'SELECT COUNT(*) c FROM sessions')).toBe(0);
	});

	it('lets no admin who is not the owner change rights', async () => {
		const admin = { user: { id: 'ann', isAdmin: true } };
		await expect(
			call(PATCH, { locals: admin, params: { id: 'bob' }, request: json({ isAdmin: true }) })
		).rejects.toMatchObject({ status: 403 });
		await expect(call(DELETE, { locals: admin, params: { id: 'bob' } })).rejects.toMatchObject({
			status: 403
		});
		expect(await count(DB, "SELECT is_admin c FROM users WHERE id = 'bob'")).toBe(0);
	});
});
