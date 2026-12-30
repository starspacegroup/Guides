import { beforeEach, describe, expect, it } from 'vitest';
import { cleanupExpiredSessions, createSession, findValidSession } from '$lib/utils/db';
import { hashSessionToken } from '$lib/utils/session';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';
import { addUser, count, earlierToday } from '../helpers/users';

// expires_at is written with Date#toISOString ('2026-01-01T10:00:00.000Z') while SQLite's
// datetime('now') yields '2026-01-01 10:00:00'. Compared as text, 'T' sorts after the space,
// so a raw comparison keeps an expired session alive until the end of its expiry day.
describe.skipIf(!sqliteAvailable)('session expiry', () => {
	let DB: ReturnType<typeof createSqliteD1>;
	beforeEach(async () => {
		DB = createSqliteD1();
		await addUser(DB, 'ann');
	});

	const expiring = async (token: string, expiresAt: string) =>
		DB.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
			.bind(await hashSessionToken(token), 'ann', expiresAt)
			.run();
	const rows = () => count(DB, 'SELECT COUNT(*) c FROM sessions');
	const inAMinute = () => new Date(Date.now() + 60_000).toISOString();

	it('accepts a session that has not expired and refuses one that has', async () => {
		const live = await createSession(DB, 'ann');
		await expiring('old', '2000-01-01T00:00:00.000Z');
		expect(await findValidSession(DB, live.token)).toMatchObject({ user_id: 'ann' });
		expect(await findValidSession(DB, 'old')).toBeNull();
	});

	it('refuses a session that expired earlier today', async () => {
		await expiring('today', earlierToday());
		expect(await findValidSession(DB, 'today')).toBeNull();
	});

	it('cleans up expired sessions, including today ones, and keeps live ones', async () => {
		await expiring('today', earlierToday());
		await expiring('old', '2000-01-01T00:00:00.000Z');
		await expiring('live', inAMinute());
		await cleanupExpiredSessions(DB);
		expect(await rows()).toBe(1);
		expect(await findValidSession(DB, 'live')).not.toBeNull();
	});

	it('removes a bounded number of rows in one run', async () => {
		await DB.exec(
			`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 6000)
			 INSERT INTO sessions (id, user_id, expires_at)
			 SELECT 's' || i, 'ann', '2000-01-01T00:00:00.000Z' FROM n`
		);
		await cleanupExpiredSessions(DB);
		expect(await rows()).toBe(1000);
		await cleanupExpiredSessions(DB);
		expect(await rows()).toBe(0);
	});
});
