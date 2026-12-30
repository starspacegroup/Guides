import { describe, expect, it, vi } from 'vitest';
import { POST } from '../../src/routes/api/setup/+server';
import { GET as search } from '../../src/routes/api/admin/users/search/+server';
import { GET as summary } from '../../src/routes/api/stats/summary/+server';
import { completeOAuth } from '$lib/server/oauth-flow';
import { createFakeKV, TEST_ENCRYPTION_KEY } from '../helpers/fake-kv';

const request = () =>
	new Request('https://x.test/api/setup', {
		method: 'POST',
		headers: { authorization: 'Bearer s' },
		body: JSON.stringify({ clientId: 'c', clientSecret: 'secret', adminGithubUsername: 'octocat' })
	});
const run = (KV: unknown) =>
	POST({
		request: request(),
		locals: {},
		platform: { env: { KV, SETUP_SECRET: 's', ENCRYPTION_KEY: TEST_ENCRYPTION_KEY } }
	} as any);
const github = () =>
	vi.stubGlobal(
		'fetch',
		vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"id":1,"login":"octocat"}'))
	);

describe('setup leaves nothing half done', () => {
	it.each([1, 2, 3])('a failure on write %i removes the keys before it', async (failAt) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		github();
		const KV = createFakeKV();
		let writes = 0;
		const put = KV.put;
		KV.put = async (key, value) => {
			if (++writes === failAt) throw new Error('KV');
			await put(key, value);
		};
		await expect(run(KV)).rejects.toMatchObject({
			status: 500,
			body: { message: expect.stringMatching(/nothing was saved/i) }
		});
		expect(KV.data.size).toBe(0);
		expect((await run(KV)).status).toBe(200);
	});

	it('puts back what an earlier, unfinished setup had stored', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		github();
		const KV = createFakeKV({ github_owner_id: '77' });
		const put = KV.put;
		KV.put = async (key, value) => {
			if (key === 'auth_config:github') throw new Error('KV');
			await put(key, value);
		};
		await expect(run(KV)).rejects.toMatchObject({ status: 500 });
		expect([...KV.data]).toEqual([['github_owner_id', '77']]);
	});

	it('says when GitHub cannot be reached, and stores nothing', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
		const KV = createFakeKV();
		await expect(run(KV)).rejects.toMatchObject({
			status: 502,
			body: { message: expect.stringContaining('GitHub') }
		});
		expect(KV.data.size).toBe(0);
	});

	it('says so when the cleanup fails as well', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		github();
		const KV = createFakeKV();
		const put = KV.put;
		KV.put = async (key, value) => {
			if (key === 'auth_config:github') throw new Error('KV');
			await put(key, value);
		};
		KV.delete = async () => {
			throw new Error('KV');
		};
		await expect(run(KV)).rejects.toMatchObject({
			body: { message: expect.stringContaining('github_owner_id') }
		});
	});
});

describe('outbound calls have a deadline', () => {
	it('setup and the user search pass a signal', async () => {
		github();
		await run(createFakeKV());
		expect(vi.mocked(fetch).mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);

		const outbound = vi.fn(
			async (_url: string, _init?: RequestInit) => new Response('{"items":[]}')
		);
		await search(searchEvent(outbound));
		expect(outbound.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
	});

	const searchEvent = (outbound: unknown) =>
		({
			url: new URL('https://x.test?q=octo'),
			locals: { user: { isAdmin: true } },
			fetch: outbound
		}) as any;

	it.each([
		[async () => new Response('', { status: 403 }), 503, /limit/],
		[async () => new Response('', { status: 429 }), 503, /limit/],
		[async () => new Response('', { status: 500 }), 502, /500/],
		[async () => Promise.reject(new DOMException('slow', 'TimeoutError')), 504, /in time/],
		[async () => Promise.reject(new Error('dns')), 502, /reach/]
	])('the user search says what GitHub did (%#)', async (outbound, status, message) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await expect(search(searchEvent(outbound))).rejects.toMatchObject({
			status,
			body: { message: expect.stringMatching(message) }
		});
	});
});

const flow = vi.hoisted(() => ({ intent: { intent: 'login' } }));
vi.mock('$lib/utils/oauth-state', async (original) => ({
	...(await original<object>()),
	verifyOAuthTransaction: async () => flow.intent,
	consumeOAuthTransaction: async () => flow.intent
}));

it('sign-in passes a signal to both provider calls', async () => {
	const calls: (RequestInit | undefined)[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			calls.push(init);
			return url.includes('access_token')
				? new Response('{"access_token":"t"}')
				: new Response('', { status: 500 });
		})
	);
	await expect(
		completeOAuth('github', {
			url: new URL('https://x.test/cb?code=c&state=s'),
			cookies: { get: () => undefined, delete: () => {} },
			locals: {},
			platform: { env: { DB: {}, GITHUB_CLIENT_ID: 'a', GITHUB_CLIENT_SECRET: 'b' } }
		} as any)
	).rejects.toMatchObject({ location: '/auth/login?error=user_fetch_failed' });
	expect(calls.map((init) => init?.signal instanceof AbortSignal)).toEqual([true, true]);
});

it('the stats summary is unavailable, not unauthorised, until a token is issued', async () => {
	const call = summary({
		request: new Request('https://x.test', { headers: { authorization: 'Bearer nks_x' } }),
		url: new URL('https://x.test'),
		platform: { env: { KV: createFakeKV(), DB: {} } }
	} as any);
	await expect(call).rejects.toMatchObject({ status: 503 });
});
