import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createFakeKV } from '../helpers/fake-kv';

/**
 * A layout guard does not run for `/admin/<page>/__data.json`, so each load needs its own. The list
 * comes from the folder: a new admin page without a guard fails here.
 */
const adminDir = join(process.cwd(), 'src/routes/admin');
const pages = readdirSync(adminDir, { recursive: true })
	.map(String)
	.filter((file) => file.endsWith('+page.server.ts'))
	.sort();
const modules = import.meta.glob('../../src/routes/admin/**/+page.server.ts');
const module = (file: string) =>
	modules[`../../src/routes/admin/${file}`]() as Promise<{ load: any; actions?: any }>;

const OWNER_ONLY = [
	'ai-keys/+page.server.ts',
	'auth-keys/+page.server.ts',
	'audit/+page.server.ts'
];

const member = { id: 'm', login: 'm', email: 'm@x.test', isOwner: false, isAdmin: false };
const admin = { ...member, id: 'a', isAdmin: true };
const owner = { ...member, id: 'o', isAdmin: true, isOwner: true };

const event = (user: unknown, fetch: unknown = vi.fn(), extra: Record<string, unknown> = {}) =>
	({
		locals: { user },
		fetch,
		params: { type: 'cloudflare', item: 'item' },
		url: new URL('https://x.test/admin'),
		cookies: { get: () => undefined },
		platform: { env: {} },
		request: new Request('https://x.test', { method: 'POST', body: new URLSearchParams() }),
		...extra
	}) as any;

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('every admin load guards itself', () => {
	it('finds the pages', () => expect(pages.length).toBeGreaterThanOrEqual(10));

	it.each(pages)('%s refuses visitors and members before it reads anything', async (file) => {
		const { load, actions = {} } = await module(file);
		for (const run of [load, ...Object.values<any>(actions)]) {
			const fetch = vi.fn();
			await expect((async () => run(event(undefined, fetch)))()).rejects.toMatchObject({
				status: 401
			});
			await expect((async () => run(event(member, fetch)))()).rejects.toMatchObject({
				status: 403
			});
			expect(fetch).not.toHaveBeenCalled();
		}
	});

	it.each(OWNER_ONLY)('%s is for the owner', async (file) => {
		const { load } = await module(file);
		await expect((async () => load(event(admin)))()).rejects.toMatchObject({ status: 403 });
	});

	it('other admins keep the pages they had', async () => {
		const users = await module('users/+page.server.ts');
		const cms = await module('cms/+page.server.ts');
		const home = await module('+page.server.ts');
		expect(await users.load(event(admin, async () => reply({ users: [1] })))).toMatchObject({
			users: [1]
		});
		expect(await cms.load(event(admin, async () => reply({ types: [1] })))).toMatchObject({
			contentTypes: [1]
		});
		expect((await home.load(event(admin))).setupInfo.hasOAuthConfig).toBe(false);
	});
});

describe('a failed load is not an empty list', () => {
	it.each(['ai-keys', 'auth-keys', 'users', 'cms'])('%s says what failed', async (page) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { load } = await module(`${page}/+page.server.ts`);
		await expect(
			load(event(owner, async () => reply({ message: 'KV is down' }, 500)))
		).rejects.toMatchObject({
			status: 500,
			body: { message: expect.stringContaining('KV is down') }
		});
		await expect(
			load(event(owner, async () => new Response('<html>', { status: 503 })))
		).rejects.toMatchObject({ status: 503 });
		await expect(
			load(
				event(owner, async () => {
					throw new Error('network');
				})
			)
		).rejects.toMatchObject({ status: 502 });
	});

	const types = { types: [{ slug: 'cloudflare', settings: { hasTags: true } }] };
	const cmsFetch = (items: () => Response, tags: () => Response) => async (url: string) =>
		url === '/api/cms/types' ? reply(types) : url.endsWith('/tags') ? tags() : items();
	const broken = () => reply({ message: 'D1 is down' }, 500);

	it('the guide list refuses to look empty, and shows the real total', async () => {
		const { load } = await module('cms/[type]/+page.server.ts');
		await expect(
			load(
				event(
					admin,
					cmsFetch(broken, () => reply({ tags: [] }))
				)
			)
		).rejects.toMatchObject({ body: { message: expect.stringContaining('D1 is down') } });
		const data = await load(
			event(
				admin,
				cmsFetch(() => reply({ items: [{}], total: 41, totalPages: 4 }), broken)
			)
		);
		expect(data).toMatchObject({ totalItems: 41, tags: [], tagsFailed: true });
	});

	it('the editor still opens when only the tags fail, and says so', async () => {
		const { load } = await module('cms/[type]/[item]/+page.server.ts');
		const item = () => reply({ item: { id: 'item' } });
		expect(await load(event(admin, cmsFetch(item, broken)))).toMatchObject({ tagsFailed: true });
		expect(
			await load(
				event(
					admin,
					cmsFetch(item, () => reply({ tags: [1] }))
				)
			)
		).toMatchObject({ tags: [1], tagsFailed: false });
	});

	it('the dashboard tells "not configured" from "could not read it"', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { load } = await module('+page.server.ts');
		const down = { get: () => Promise.reject(new Error('KV')) };
		expect(
			(await load(event(admin, undefined, { platform: { env: { KV: down } } }))).loadFailed
		).toBe(true);
		expect(
			(await load(event(admin, undefined, { platform: { env: { KV: createFakeKV() } } })))
				.loadFailed
		).toBe(false);
	});

	it('the audit log fails instead of claiming that nothing changed', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { load } = await module('audit/+page.server.ts');
		const DB = {
			prepare: () => {
				throw new Error('no such table: admin_actions');
			}
		};
		await expect(
			load(event(owner, undefined, { platform: { env: { DB } } }))
		).rejects.toMatchObject({
			status: 503
		});
	});
});
