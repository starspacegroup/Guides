import { describe, expect, it, vi } from 'vitest';
import { authHandler } from '../../src/hooks.server';
import { createSession } from '$lib/utils/db';
import { signValue } from '$lib/utils/session';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const SECRET = 'test-secret';

async function visit(cookie: string, env: Record<string, unknown>) {
	const event = {
		cookies: { get: () => cookie, delete: vi.fn() },
		locals: { user: { id: 'stale' } },
		platform: { env: { SESSION_SECRET: SECRET, ...env } }
	} as any;
	await authHandler({ event, resolve: async () => new Response('ok') } as any);
	return { user: event.locals.user, deleted: event.cookies.delete.mock.calls.length > 0 };
}

const failing = {
	prepare: () => {
		throw new Error('D1_ERROR: network connection lost');
	}
};

/** The real hook, real signatures and a real database. */
describe.skipIf(!sqliteAvailable)('the session cookie outlives an outage', () => {
	async function signedIn() {
		const DB = createSqliteD1(['0001_initial_schema.sql']);
		await DB.prepare("INSERT INTO users (id, email) VALUES ('1', 'a@x.test')").run();
		const { token, id } = await createSession(DB, '1', 7);
		return { DB, id, cookie: await signValue({ token }, SECRET) };
	}

	it('signs in with a good cookie', async () => {
		const { DB, cookie } = await signedIn();
		expect(await visit(cookie, { DB })).toMatchObject({ user: { id: '1' }, deleted: false });
	});

	it('deletes the cookie for a bad signature and for a revoked session', async () => {
		const { DB, cookie } = await signedIn();
		expect(await visit(`${cookie}x`, { DB })).toEqual({ user: undefined, deleted: true });
		await DB.prepare('DELETE FROM sessions').run();
		expect(await visit(cookie, { DB })).toEqual({ user: undefined, deleted: true });
	});

	it('keeps the cookie, signed out, while something else is broken', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { DB, cookie } = await signedIn();
		const kept = { user: undefined, deleted: false };
		expect(await visit(cookie, { DB: failing })).toEqual(kept);
		expect(await visit(cookie, {})).toEqual(kept);
		const KV = { get: () => Promise.reject(new Error('KV')) };
		expect(await visit(cookie, { DB, KV })).toEqual(kept);
	});

	it('keeps the cookie when the signing secret is missing in production', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.stubEnv('DEV', false);
		const { DB, cookie } = await signedIn();
		expect(await visit(cookie, { DB, SESSION_SECRET: undefined })).toEqual({
			user: undefined,
			deleted: false
		});
		vi.unstubAllEnvs();
	});
});
