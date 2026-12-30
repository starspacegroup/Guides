import { beforeEach, describe, expect, it } from 'vitest';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';
import { addUser } from '../helpers/users';
import {
	createSession,
	createUser,
	deleteSession,
	findUserByEmail,
	findUserById,
	findValidSession
} from '$lib/utils/db';
import {
	buildDatabaseSessionCookieHeader,
	decodeDatabaseSessionCookie,
	hashSessionToken,
	signValue,
	verifySignedValue
} from '$lib/utils/session';

describe.skipIf(!sqliteAvailable)('database sessions', () => {
	let DB: ReturnType<typeof createSqliteD1>;
	beforeEach(() => {
		DB = createSqliteD1();
	});

	it('creates a user and finds it by email and by id', async () => {
		const user = await createUser(DB, 'u@example.com', 'User');
		expect(await findUserByEmail(DB, 'u@example.com')).toMatchObject({ id: user.id });
		expect(await findUserById(DB, user.id)).toMatchObject({ email: 'u@example.com' });
		expect(await findUserByEmail(DB, "u@example.com' OR '1'='1")).toBeNull();
		await expect(createUser(DB, 'u@example.com')).rejects.toThrow(/UNIQUE/);
	});

	it('rejects an insert that returns no row', async () => {
		const empty = { prepare: () => ({ bind: () => ({ first: async () => null }) }) };
		await expect(createUser(empty as any, 'u@example.com')).rejects.toThrow(
			'Failed to create user'
		);
	});

	it('stores only a digest, and deletion by token ends the session', async () => {
		await addUser(DB, 'ann');
		const session = await createSession(DB, 'ann', 1);
		const stored = await DB.prepare('SELECT id FROM sessions').first<{ id: string }>();
		expect(stored!.id).toBe(await hashSessionToken(session.token));
		expect(stored!.id).not.toBe(session.token);
		expect(await findValidSession(DB, stored!.id)).toBeNull();
		await deleteSession(DB, session.token);
		expect(await findValidSession(DB, session.token)).toBeNull();
	});

	it('refuses a session for a user that does not exist', async () => {
		await expect(createSession(DB, 'nobody')).rejects.toThrow(/FOREIGN KEY/);
	});
});

describe('signed session cookies', () => {
	it('round trips valid values and rejects malformed or tampered values', async () => {
		const signed = await signValue({ token: 'opaque' }, 'secret');
		expect(await verifySignedValue(signed, 'secret')).toEqual({ token: 'opaque' });
		expect(await verifySignedValue(signed, 'wrong')).toBeNull();
		expect(await verifySignedValue(`${signed}.extra`, 'secret')).toBeNull();
		expect(await verifySignedValue('bad.%%%', 'secret')).toBeNull();
		expect(await verifySignedValue(undefined, 'secret')).toBeNull();
		expect(
			await decodeDatabaseSessionCookie(await signValue({ token: 1 }, 'secret'), 'secret')
		).toBeNull();
	});

	it('requires a secret and creates appropriately scoped headers', async () => {
		await expect(
			buildDatabaseSessionCookieHeader('', new URL('https://example.com'), 'secret')
		).rejects.toThrow('empty');
		const secure = await buildDatabaseSessionCookieHeader(
			'token',
			new URL('https://example.com'),
			'secret'
		);
		expect(secure).toContain('HttpOnly');
		expect(secure).toContain('Secure');
		expect(await decodeDatabaseSessionCookie(secure.split(';')[0].slice(8), 'secret')).toBe(
			'token'
		);
		const local = await buildDatabaseSessionCookieHeader(
			'token',
			new URL('http://localhost'),
			'secret'
		);
		expect(local).not.toContain('Secure');
	});
});
