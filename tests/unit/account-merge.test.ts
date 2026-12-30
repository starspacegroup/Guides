import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeAccounts } from '$lib/services/account-merge';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';
import { addUser, count } from '../helpers/users';

// Sessions and admin rights across a merge are covered in session-revocation.test.ts.
describe.skipIf(!sqliteAvailable)('mergeAccounts keeps what the retired account made', () => {
	let DB: ReturnType<typeof createSqliteD1>;
	const run = (sql: string, ...values: unknown[]) =>
		DB.prepare(sql)
			.bind(...values)
			.run();
	const all = async (sql: string) => (await DB.prepare(sql).all()).results;

	beforeEach(async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		DB = createSqliteD1();
		await addUser(DB, 'old');
		await addUser(DB, 'new');
		await run(
			"INSERT INTO oauth_accounts (id, user_id, provider, provider_account_id) VALUES ('l', 'old', 'github', '1')"
		);
		await run(
			"INSERT INTO chat_messages (id, user_id, role, content) VALUES ('m', 'old', 'user', 'x')"
		);
		const types = await all('SELECT id FROM content_types ORDER BY slug LIMIT 2');
		const [first, second] = types.map((row: any) => row.id);
		await run(
			"INSERT INTO content_items (id, content_type_id, slug, title, author_id, last_edited_by) VALUES ('i', ?, 'merge-test', 'T', 'old', 'old')",
			first
		);
		await run(
			"INSERT INTO guide_revisions (id, content_item_id, revision_number, edited_by) VALUES ('r', 'i', 1, 'old')"
		);
		const grant =
			'INSERT INTO section_contributors (id, content_type_id, user_id, role, granted_by) VALUES (?, ?, ?, ?, ?)';
		// Both hold the first section; only the retired account holds the second.
		await run(grant, 'g1', first, 'old', 'owner', null);
		await run(grant, 'g2', first, 'new', 'reviewer', 'old');
		await run(grant, 'g3', second, 'old', 'editor', 'old');
	});

	it('moves sign-in links, chat, authorship and history, then removes the account', async () => {
		await mergeAccounts(DB, 'old', 'new');
		expect(await count(DB, "SELECT COUNT(*) c FROM users WHERE id = 'old'")).toBe(0);
		expect(await all('SELECT user_id FROM oauth_accounts')).toEqual([{ user_id: 'new' }]);
		expect(await all('SELECT user_id FROM chat_messages')).toEqual([{ user_id: 'new' }]);
		expect(await all("SELECT author_id, last_edited_by FROM content_items WHERE id = 'i'")).toEqual(
			[{ author_id: 'new', last_edited_by: 'new' }]
		);
		expect(await all('SELECT edited_by FROM guide_revisions')).toEqual([{ edited_by: 'new' }]);
	});

	it('moves section grants, and keeps the survivor role where both held one', async () => {
		await mergeAccounts(DB, 'old', 'new');
		expect(
			await all('SELECT id, user_id, role, granted_by FROM section_contributors ORDER BY id')
		).toEqual([
			{ id: 'g2', user_id: 'new', role: 'reviewer', granted_by: 'new' },
			{ id: 'g3', user_id: 'new', role: 'editor', granted_by: 'new' }
		]);
	});

	it('changes nothing when one statement of the merge fails', async () => {
		await DB.exec(
			"CREATE TRIGGER keep BEFORE DELETE ON users BEGIN SELECT RAISE(ABORT, 'no'); END"
		);
		await expect(mergeAccounts(DB, 'old', 'new')).rejects.toThrow();
		expect(await all('SELECT user_id FROM oauth_accounts')).toEqual([{ user_id: 'old' }]);
		expect(await count(DB, 'SELECT COUNT(*) c FROM section_contributors')).toBe(3);
	});
});
