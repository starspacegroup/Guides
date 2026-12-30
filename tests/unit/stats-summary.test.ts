import { describe, expect, it, vi } from 'vitest';
import { loadStatsSummary, parseTrafficWindow } from '../../src/lib/server/stats-summary';
import { issueStatsToken } from '../../src/lib/server/stats-token';
import { recordPageView, utcDay } from '../../src/lib/utils/page-views';
import { load as statsPage } from '../../src/routes/admin/stats/+page.server';
import { GET } from '../../src/routes/api/stats/summary/+server';
import { createFakeKV } from '../helpers/fake-kv';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const api = (platform: unknown, token?: string) =>
	GET({
		platform,
		url: new URL('https://x.test/api/stats/summary?window=7'),
		request: new Request('https://x.test', {
			headers: token ? { authorization: `Bearer ${token}` } : {}
		})
	} as any);

const view = (now: Date) => ({
	day: utcDay(now),
	hour: now.getUTCHours(),
	pathKey: '/[contentType]/[slug]',
	signedIn: false
});

describe('stats window', () => {
	it('falls back to 30 days', () => {
		expect(parseTrafficWindow('7')).toBe(7);
		expect(parseTrafficWindow('8')).toBe(30);
		expect(parseTrafficWindow(null)).toBe(30);
	});

	it('reports failed queries as null, never zero', async () => {
		const broken = {
			prepare: () => {
				const statement = {
					bind: () => statement,
					first: () => Promise.reject(new Error('x')),
					all: () => Promise.reject(new Error('x'))
				};
				return statement;
			}
		} as any;
		const summary = await loadStatsSummary(broken, 7);
		expect(summary.totals).toEqual({ users: null, published: null, drafts: null });
		expect(summary.traffic.daily).toBeNull();
		expect(summary.traffic.referrers).toBeNull();
		expect(summary.traffic.audience.devices).toBeNull();
		expect(summary.failed).toEqual(expect.arrayContaining(['members', 'drafts', 'requests']));
		expect(summary.traffic.classes).toBeNull();
		expect(summary.usage).toBeNull();
	});
});

describe.skipIf(!sqliteAvailable)('stats from a real database', () => {
	it('counts views, and the API needs the issued token', async () => {
		const DB = createSqliteD1();
		const KV = createFakeKV();
		await recordPageView(DB, view(new Date()));
		const platform = { env: { DB, KV } };

		// No token issued is a fault of the site, not of the caller.
		await expect(api(platform)).rejects.toMatchObject({ status: 503 });
		const { token } = await issueStatsToken(KV as any);
		await expect(api(platform, 'nks_wrong')).rejects.toMatchObject({ status: 401 });
		await expect(api({ env: {} }, token)).rejects.toMatchObject({ status: 503 });

		const body = await (await api(platform, token)).json();
		expect(body.site.name).toBe('Guides');
		expect(body.traffic.daily).toMatchObject([{ views: 1 }]);
		expect(body.totals.published).toBeGreaterThan(0);
	});

	it('the admin page shows the token only to the owner, and refuses others', async () => {
		const DB = createSqliteD1();
		const KV = createFakeKV();
		await issueStatsToken(KV as any);
		const run = (user: unknown, db: unknown = DB) =>
			statsPage({
				locals: { user },
				platform: { env: { DB: db, KV } },
				url: new URL('https://x.test/admin/stats')
			} as any) as Promise<any>;

		expect((await run({ isOwner: true })).token.prefix).toContain('nks_');
		expect((await run({ isAdmin: true })).token).toBeNull();
		await expect(run({})).rejects.toMatchObject({ status: 403 });
		await expect(run({ isAdmin: true }, null)).rejects.toMatchObject({ status: 503 });
	});

	it('says the token could not be read when KV fails, on the page and on the API', async () => {
		const DB = createSqliteD1();
		const KV = {
			get: async () => {
				throw new Error('kv down');
			}
		};
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const page = (await statsPage({
			locals: { user: { isOwner: true } },
			platform: { env: { DB, KV } },
			url: new URL('https://x.test/admin/stats')
		} as any)) as any;
		expect(page).toMatchObject({ token: null, tokenUnavailable: true });
		await expect(
			GET({
				request: new Request('https://x.test/api/stats/summary', {
					headers: { authorization: 'Bearer nks_abc' }
				}),
				platform: { env: { DB, KV } },
				url: new URL('https://x.test/api/stats/summary')
			} as any)
		).rejects.toMatchObject({
			status: 503,
			body: { message: 'The stats token could not be read. Try again.' }
		});
		vi.restoreAllMocks();
	});
});
