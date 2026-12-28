import { describe, expect, it } from 'vitest';
import { isSecretEnvelope } from '../../src/lib/server/secret-box';
import { getAuthProviderCredentials } from '../../src/lib/utils/auth-provider-config';
import { getEnabledOpenAIKey } from '../../src/lib/services/openai-chat';
import { createFakeKV as fakeKv } from '../helpers/fake-kv';

const config = JSON.stringify({ clientId: 'id', clientSecret: 'plain-client-secret' });
const aiKey = JSON.stringify({ id: 'k', provider: 'openai', apiKey: 'sk-plain-value-1234' });

describe('secrets already stored in plain text keep working', () => {
	it.each([
		['with ENCRYPTION_KEY', btoa('0123456789abcdef0123456789abcdef')],
		['without ENCRYPTION_KEY', undefined]
	])('%s: an OAuth client secret is read, sealed only with a key', async (_label, key) => {
		const kv = fakeKv({ 'auth_config:github': config });
		const platform = { env: { KV: kv, ENCRYPTION_KEY: key } } as any;
		for (let read = 0; read < 2; read++) {
			expect(await getAuthProviderCredentials(platform, 'github')).toEqual({
				clientId: 'id',
				clientSecret: 'plain-client-secret'
			});
		}
		const stored = JSON.parse((await kv.get('auth_config:github'))!);
		expect(isSecretEnvelope(stored.clientSecret)).toBe(Boolean(key));
	});

	it('reads an AI key stored in plain text and leaves it without a key', async () => {
		const kv = fakeKv({ ai_keys_list: '["k"]', 'ai_key:k': aiKey });
		const platform = { env: { KV: kv } } as any;
		expect((await getEnabledOpenAIKey(platform))?.apiKey).toBe('sk-plain-value-1234');
		expect((await kv.get('ai_key:k'))!).toBe(aiKey);
		expect((await getEnabledOpenAIKey(platform))?.apiKey).toBe('sk-plain-value-1234');
	});
});
