import { describe, expect, it, vi } from 'vitest';
import { load } from '../../src/routes/profile/+page.server';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';
import { addUser } from '../helpers/users';

describe.skipIf(!sqliteAvailable)('profile load', () => {
	it('writes no account data to the log', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		const DB = createSqliteD1();
		await addUser(DB, '7');
		await DB.prepare("UPDATE users SET github_login = 'ann' WHERE id = '7'").run();
		const data = (await load({
			locals: { user: { id: '7', login: 'ann' } },
			platform: { env: { DB } }
		} as any)) as any;
		expect(data.connectedAccounts).toHaveLength(1);
		expect(log).not.toHaveBeenCalled();
		log.mockRestore();
	});
});
