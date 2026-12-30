import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
	aiKeySpec,
	readRecordWithSecret,
	redactRecord,
	sealSecret
} from '$lib/server/secret-store';
import { isSecretEnvelope } from '$lib/server/secret-box';
import * as aiKeys from '../../src/routes/api/admin/ai-keys/+server';
import * as aiKey from '../../src/routes/api/admin/ai-keys/[id]/+server';
import * as aiToggle from '../../src/routes/api/admin/ai-keys/[id]/toggle/+server';
import * as authKeys from '../../src/routes/api/admin/auth-keys/+server';
import * as authKey from '../../src/routes/api/admin/auth-keys/[id]/+server';
import * as setup from '../../src/routes/api/setup/+server';
import { createFakeKV, TEST_ENCRYPTION_KEY } from '../helpers/fake-kv';

const SECRET = 'sk-abcdefghijklmnop1234';
const legacyKey = JSON.stringify({ id: 'k', name: 'Old', provider: 'openai', apiKey: SECRET });
const legacyAuth = JSON.stringify({
	id: 'd',
	provider: 'discord',
	clientId: 'cid',
	clientSecret: SECRET,
	createdAt: 'x',
	updatedAt: 'x'
});

function event(
	body: unknown,
	KV: unknown,
	env: Record<string, unknown> = {},
	params = { id: 'k' }
) {
	return {
		locals: { user: { id: 'o', isOwner: true, isAdmin: true } },
		params,
		platform: { env: { KV, SETUP_SECRET: 's', ...env } },
		request: new Request('https://x.test', {
			method: 'POST',
			headers: { authorization: 'Bearer s' },
			body: JSON.stringify(body)
		})
	} as any;
}

const store = () =>
	createFakeKV({ ai_keys_list: '["k"]', 'ai_key:k': legacyKey, 'auth_config:discord': legacyAuth });

describe('no ENCRYPTION_KEY, no write', () => {
	it('sealing refuses', async () => {
		await expect(sealSecret({ env: {} } as any, 'p', 'r', 'x')).rejects.toMatchObject({
			code: 'missing-key'
		});
	});

	const oauth = { name: 'D', provider: 'discord', clientId: 'cid', clientSecret: SECRET };
	const writes: [string, (e: any) => unknown, unknown, { id: string }][] = [
		['add an AI key', aiKeys.POST, { name: 'n', apiKey: SECRET }, { id: '' }],
		['change an AI key', aiKey.PUT, { name: 'n', apiKey: SECRET }, { id: 'k' }],
		['switch an unsealed AI key', aiKey.PATCH, { enabled: false }, { id: 'k' }],
		['toggle an unsealed AI key', aiToggle.PATCH, { enabled: false }, { id: 'k' }],
		['add a provider', authKeys.POST, oauth, { id: '' }],
		['change a provider', authKey.PUT, oauth, { id: 'd' }],
		[
			'first setup',
			setup.POST,
			{ clientId: 'c', clientSecret: SECRET, adminGithubUsername: 'octocat' },
			{ id: '' }
		]
	];

	it.each(writes)(
		'%s: 503 that names the setting, nothing stored',
		async (_n, run, body, params) => {
			vi.stubGlobal(
				'fetch',
				vi.fn(async () => new Response(JSON.stringify({ id: 1, login: 'octocat' })))
			);
			const KV = store();
			const before = new Map(KV.data);
			await expect((async () => run(event(body, KV, {}, params)))()).rejects.toMatchObject({
				status: 503,
				body: { message: expect.stringContaining('ENCRYPTION_KEY') }
			});
			expect(KV.data).toEqual(before);
		}
	);

	it.each(writes)('%s: a malformed key is named too', async (_n, run, body, params) => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(JSON.stringify({ id: 1, login: 'octocat' })))
		);
		const KV = store();
		const before = new Map(KV.data);
		await expect(
			(async () => run(event(body, KV, { ENCRYPTION_KEY: 'short' }, params)))()
		).rejects.toMatchObject({ status: 503 });
		expect(KV.data).toEqual(before);
	});

	it('an old plaintext value still reads, and is sealed once a key exists', async () => {
		const KV = store();
		const read = (env: Record<string, unknown>) =>
			readRecordWithSecret({ env: { KV, ...env } } as any, 'ai_key:k', aiKeySpec('k'));
		expect((await read({}))?.record.apiKey).toBe(SECRET);
		expect(KV.data.get('ai_key:k')).toBe(legacyKey);
		expect((await read({ ENCRYPTION_KEY: TEST_ENCRYPTION_KEY }))?.record.apiKey).toBe(SECRET);
		expect(isSecretEnvelope(JSON.parse(KV.data.get('ai_key:k')!).apiKey)).toBe(true);
	});

	it('a bad request keeps its own status', async () => {
		await expect(aiKeys.POST(event({ name: 'n' }, store()))).rejects.toMatchObject({ status: 400 });
		await expect(
			aiKey.PUT(event({ name: 'n' }, createFakeKV(), {}, { id: 'gone' }))
		).rejects.toMatchObject({ status: 404 });
	});
});

describe('key lists say "configured, ends in ..." and nothing more', () => {
	const env = { ENCRYPTION_KEY: TEST_ENCRYPTION_KEY };

	it('for AI keys, legacy and sealed', async () => {
		const KV = store();
		const list = async () => (await aiKeys.GET(event({}, KV, env))).text();
		expect(await list()).not.toContain(SECRET);
		expect(JSON.parse(await list()).keys[0]).toMatchObject({
			apiKeyConfigured: true,
			apiKeyLast4: '1234'
		});
		const saved = await (
			await aiKey.PUT(event({ name: 'n', apiKey: 'sk-new-secret-value-9876' }, KV, env))
		).json();
		expect(saved.key).toMatchObject({ apiKeyConfigured: true, apiKeyLast4: '9876' });
		expect(JSON.stringify(saved)).not.toMatch(/sk-new|v1\./);
		expect(await list()).not.toMatch(/sk-new|v1\./);
	});

	it('for sign-in providers', async () => {
		const KV = store();
		const text = await (await authKeys.GET(event({}, KV, env))).text();
		expect(text).not.toContain(SECRET);
		expect(JSON.parse(text).keys).toMatchObject([
			{ provider: 'discord', clientSecretConfigured: true, clientSecretLast4: '1234' }
		]);
	});

	it('gives no hint for a short secret, and none for a sealed one without its hint', () => {
		const spec = aiKeySpec('k');
		expect(redactRecord({ apiKey: 'short' }, spec)).toEqual({
			apiKeyConfigured: true,
			apiKeyLast4: null
		});
		expect(redactRecord({}, spec)).toEqual({ apiKeyConfigured: false, apiKeyLast4: null });
		const sealed = `v1.${'A'.repeat(16)}.${'B'.repeat(30)}`;
		expect(redactRecord({ apiKey: sealed }, spec).apiKeyLast4).toBeNull();
	});
});

it('both example files tell a developer how to make the key', () => {
	for (const file of ['.env.example', '.dev.vars.example']) {
		const text = readFileSync(file, 'utf8');
		expect(text).toMatch(/^ENCRYPTION_KEY=/m);
		expect(text).toContain('openssl rand -base64 32');
	}
});
