import { describe, expect, it, vi } from 'vitest';
import { GET } from '../../src/routes/api/admin/ai-keys/models/+server';
import { createFakeKV } from '../helpers/fake-kv';

describe('model list from OpenAI', () => {
	it('puts a deadline on the request', async () => {
		const deadline = vi.spyOn(AbortSignal, 'timeout');
		const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ data: [] }));
		vi.stubGlobal('fetch', fetcher);
		const KV = createFakeKV({
			ai_keys_list: '["1"]',
			'ai_key:1': JSON.stringify({ provider: 'openai', apiKey: 'sk-test' })
		});
		await GET({
			platform: { env: { KV } },
			locals: { user: { isOwner: true } },
			url: new URL('https://x.test/api/admin/ai-keys/models')
		} as any);
		expect(deadline).toHaveBeenCalledWith(10_000);
		expect(fetcher.mock.calls[0][1]?.signal).toBe(deadline.mock.results[0].value);
		deadline.mockRestore();
	});
});
