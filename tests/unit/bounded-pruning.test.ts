import { describe, expect, it, vi } from 'vitest';
import { pruneAudit } from '$lib/server/audit';
import { createOAuthTransaction, OAUTH_PRUNE_BUDGET } from '$lib/utils/oauth-state';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

describe.skipIf(!sqliteAvailable)('retention deletes are capped', () => {
	const count = async (db: any, table: string) =>
		(await db.prepare(`SELECT COUNT(*) c FROM ${table}`).first()).c;

	it('the audit log drains over several runs and keeps recent rows', async () => {
		const db = createSqliteD1(['0018_admin_audit.sql']);
		await db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 6000)
			INSERT INTO admin_actions (id, actor_login, action, summary, created_at)
			SELECT 'old' || i, 'a', 'x', 's', '2000-01-01T00:00:00Z' FROM n`);
		await db.exec(
			"INSERT INTO admin_actions (id, actor_login, action, summary) VALUES ('new', 'a', 'x', 's')"
		);
		expect(await pruneAudit(db)).toBe(5000);
		expect(await pruneAudit(db)).toBe(1000);
		expect(await pruneAudit(db)).toBe(0);
		expect(await count(db, 'admin_actions')).toBe(1);
	});

	it('starting a sign-in removes a bounded number of spent transactions, never a live one', async () => {
		const db = createSqliteD1(['0013_oauth_transactions.sql']);
		const spent = OAUTH_PRUNE_BUDGET + 50;
		await db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${spent})
			INSERT INTO oauth_transactions (id, provider, intent, expires_at)
			SELECT 'old' || i, 'github', 'login', '2000-01-01T00:00:00Z' FROM n`);
		await createOAuthTransaction(db, 'github', 'login', undefined, undefined, 's');
		expect(await count(db, 'oauth_transactions')).toBe(50 + 1);
		await createOAuthTransaction(db, 'github', 'login', undefined, undefined, 's');
		expect(await count(db, 'oauth_transactions')).toBe(2);
	});
});

it('a failed sweep does not stop a sign-in', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	const db = {
		prepare: (sql: string) => ({
			bind: () => ({
				run: async () => {
					if (sql.startsWith('DELETE')) throw new Error('D1');
					return {};
				}
			})
		})
	} as any;
	expect(
		(await createOAuthTransaction(db, 'github', 'login', undefined, undefined, 's')).state
	).toBeTruthy();
});
