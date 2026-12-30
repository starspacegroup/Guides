import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	consumeOAuthTransaction,
	createOAuthTransaction,
	verifyOAuthTransaction
} from '$lib/utils/oauth-state';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';
import { count, earlierToday } from '../helpers/users';

describe.skipIf(!sqliteAvailable)('OAuth transactions', () => {
	let DB: ReturnType<typeof createSqliteD1>;
	beforeEach(() => {
		DB = createSqliteD1();
	});

	const start = () => createOAuthTransaction(DB, 'github', 'login', undefined, undefined, 'secret');
	const jar = (cookie: string) => ({ get: () => cookie, delete: vi.fn() });
	const expire = (at: string) =>
		DB.prepare('UPDATE oauth_transactions SET expires_at = ?').bind(at).run();
	const rows = () => count(DB, 'SELECT COUNT(*) c FROM oauth_transactions');

	it('accepts a fresh transaction once', async () => {
		const { state, cookie } = await start();
		const use = () => consumeOAuthTransaction(DB, 'github', state, jar(cookie), 'secret');
		expect(await verifyOAuthTransaction(DB, 'github', state, jar(cookie), 'secret')).not.toBeNull();
		expect(await use()).not.toBeNull();
		expect(await use()).toBeNull();
	});

	it.each([
		['long ago', () => '2000-01-01T00:00:00.000Z'],
		['earlier today', earlierToday]
	])('refuses a transaction that expired %s', async (_name, at) => {
		const { state, cookie } = await start();
		await expire(at());
		expect(await verifyOAuthTransaction(DB, 'github', state, jar(cookie), 'secret')).toBeNull();
		expect(await consumeOAuthTransaction(DB, 'github', state, jar(cookie), 'secret')).toBeNull();
	});

	it('drops consumed and expired rows when a new transaction is issued', async () => {
		const spent = await start();
		await consumeOAuthTransaction(DB, 'github', spent.state, jar(spent.cookie), 'secret');
		await start();
		await expire(earlierToday());
		const live = await start();
		expect(await rows()).toBe(1);
		expect(
			await verifyOAuthTransaction(DB, 'github', live.state, jar(live.cookie), 'secret')
		).not.toBeNull();
	});

	it('issues the transaction even when pruning fails', async () => {
		await start();
		await expire(earlierToday());
		await DB.exec(
			"CREATE TRIGGER no_prune BEFORE DELETE ON oauth_transactions BEGIN SELECT RAISE(ABORT, 'no'); END"
		);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const issued = await start();
		expect(issued.cookie).toBeTruthy();
		expect(await rows()).toBe(2);
	});
});
