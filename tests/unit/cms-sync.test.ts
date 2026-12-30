/** syncContentTypes runs once for concurrent callers (reliability/single-flight-shared-setup). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contentTypeRegistry } from '../../src/lib/cms/registry';
import { listContentItems, syncContentTypes } from '../../src/lib/services/cms';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

function fakeDb(all: () => Promise<{ results: unknown[] }>) {
	const sql: string[] = [];
	const db = {
		prepare: vi.fn((text: string) => {
			sql.push(text);
			const statement = {
				bind: () => statement,
				all: text.startsWith('SELECT * FROM content_items')
					? async () => ({ results: [] })
					: all,
				first: async () => ({ count: 0 })
			};
			return statement;
		}),
		batch: vi.fn(async () => [])
	};
	return { db: db as any, sql };
}

describe('syncContentTypes single flight', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('reads and writes once for twenty concurrent callers', async () => {
		const all = vi.fn(async () => ({ results: [] }));
		const { db } = fakeDb(all);
		await Promise.all(Array.from({ length: 20 }, () => syncContentTypes(db)));
		expect(all).toHaveBeenCalledTimes(1);
		expect(db.batch).toHaveBeenCalledTimes(1);
	});

	it('gives every waiter the error, then tries again', async () => {
		const all = vi
			.fn()
			.mockRejectedValueOnce(new Error('down'))
			.mockResolvedValue({ results: [] });
		const { db } = fakeDb(all);
		const results = await Promise.allSettled([syncContentTypes(db), syncContentTypes(db)]);
		expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
		await syncContentTypes(db);
		expect(db.batch).toHaveBeenCalledTimes(1);
	});

	it('does not let one hung run block later callers', async () => {
		vi.useFakeTimers();
		const all = vi
			.fn()
			.mockReturnValueOnce(new Promise(() => {}))
			.mockResolvedValue({ results: [] });
		const { db } = fakeDb(all);
		void syncContentTypes(db);
		const second = syncContentTypes(db);
		await vi.advanceTimersByTimeAsync(10_000);
		await second;
		expect(db.batch).toHaveBeenCalledTimes(1);
	});

	it('inserts with ON CONFLICT DO NOTHING', async () => {
		const { db, sql } = fakeDb(async () => ({ results: [] }));
		await syncContentTypes(db);
		expect(sql.filter((s) => s.includes('INSERT INTO content_types'))).toHaveLength(
			contentTypeRegistry.length
		);
		expect(sql.find((s) => s.includes('INSERT INTO content_types'))).toContain(
			'ON CONFLICT(slug) DO NOTHING'
		);
	});

	it('breaks sort ties by id', async () => {
		const { db, sql } = fakeDb(async () => ({ results: [] }));
		await listContentItems(db, 'type', { sortBy: 'sort_order', sortDirection: 'asc' });
		expect(sql.at(-1)).toContain('ORDER BY sort_order ASC, id ASC');
	});
});

describe.skipIf(!sqliteAvailable)('syncContentTypes on real SQL', () => {
	it('survives another isolate inserting first', async () => {
		const db = createSqliteD1();
		await db.prepare('DELETE FROM content_types').run();
		const real = db.batch.bind(db);
		vi.spyOn(db, 'batch').mockImplementation(async (statements) => {
			await real(statements);
			return real(statements);
		});
		await expect(syncContentTypes(db)).resolves.toBeUndefined();
	});
});
