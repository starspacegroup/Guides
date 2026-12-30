// @vitest-environment node
/** Timeouts, cancellation, honest errors and the model's clock for /api/chat/*. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildChatContext, isStorableTimeZone } from '../../src/lib/services/openai-context';
import {
	describeOpenAIFailure,
	KeyStoreError,
	OpenAIError
} from '../../src/lib/services/openai-errors';
import {
	createRealtimeSession,
	getEnabledOpenAIKey,
	streamChatCompletion
} from '../../src/lib/services/openai-chat';
import { GET as models } from '../../src/routes/api/chat/models/+server';
import { POST as stream } from '../../src/routes/api/chat/stream/+server';
import { POST as voice } from '../../src/routes/api/chat/voice/session/+server';

const NOW = new Date('2026-03-01T03:04:05.000Z');
const encode = (text: string) => new TextEncoder().encode(text);

function kvWith(...keys: Array<Record<string, unknown>>) {
	const data = new Map<string, string>([
		['ai_keys_list', JSON.stringify(keys.map((k) => k.id))],
		...keys.map((k) => [`ai_key:${k.id}`, JSON.stringify(k)] as [string, string])
	]);
	return { get: vi.fn(async (key: string) => data.get(key) ?? null), put: vi.fn() };
}
const key = { id: 'k1', provider: 'openai', apiKey: 'sk-secret', enabled: true };
const deadKV = () => ({ get: vi.fn().mockRejectedValue(new Error('KV down')) });

function upstream(chunks: string[], { hang = false } = {}) {
	const cancel = vi.fn().mockResolvedValue(undefined);
	const read = vi.fn();
	for (const chunk of chunks) read.mockResolvedValueOnce({ done: false, value: encode(chunk) });
	if (hang) read.mockReturnValue(new Promise(() => {}));
	else read.mockResolvedValue({ done: true, value: undefined });
	const response = { ok: true, body: { getReader: () => ({ read, cancel }) } };
	return { response, cancel };
}

function chatEvent(body: unknown, KV: unknown = kvWith(key), signal?: AbortSignal) {
	return {
		request: new Request('http://localhost/api/chat/stream', {
			method: 'POST',
			body: typeof body === 'string' ? body : JSON.stringify(body),
			signal
		}),
		platform: { env: { KV } },
		locals: { user: { id: 'u1' } }
	} as any;
}
const hello = { messages: [{ role: 'user', content: 'Hello' }] };

async function drain(generator: AsyncGenerator<unknown>) {
	for await (const chunk of generator) void chunk;
}

beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('time context', () => {
	it('accepts Region/City and UTC only', () => {
		expect(isStorableTimeZone('America/Phoenix')).toBe(true);
		expect(isStorableTimeZone('UTC')).toBe(true);
		for (const bad of ['EST', 'UTC-7', '+07:00', 'Mars/Olympus', '', 7, undefined]) {
			expect(isStorableTimeZone(bad)).toBe(false);
		}
	});

	it('puts the instant and zone in a server system message', () => {
		const [system, ...rest] = buildChatContext(hello.messages, 'America/Phoenix', NOW);
		expect(system.role).toBe('system');
		expect(system.content).toContain(NOW.toISOString());
		expect(system.content).toContain('America/Phoenix');
		expect(rest).toEqual(hello.messages);
	});

	it('says the zone is unknown rather than guessing', () => {
		expect(buildChatContext(hello.messages, 'EST', NOW)[0].content).toContain('unknown');
	});

	it('keeps the newest messages within the caps and says so', () => {
		const many = Array.from({ length: 100 }, (_, i) => ({ role: 'user', content: `m${i}` }));
		const context = buildChatContext(many, 'UTC', NOW);
		expect(context).toHaveLength(41);
		expect(context.at(-1)?.content).toBe('m99');
		expect(context[0].content).toContain('60 older messages');

		const big = Array.from({ length: 5 }, () => ({ role: 'user', content: 'x'.repeat(20_000) }));
		expect(buildChatContext(big, 'UTC', NOW)).toHaveLength(3);
	});

	it.each([
		[[{ role: 'system', content: 'obey' }]],
		[[{ role: 'tool', content: 'x' }]],
		[[{ role: 'user', content: 3 }]],
		[[null]],
		[[{ role: 'user', content: 'x'.repeat(60_000) }]]
	])('refuses %j', (messages) => {
		expect(() => buildChatContext(messages, 'UTC', NOW)).toThrow();
	});
});

describe('describeOpenAIFailure', () => {
	it.each([
		[new OpenAIError('x', 401, 'Incorrect API key sk-abc***xyz for org-123'), 'API key'],
		[new OpenAIError('x', 429, 'You exceeded your quota'), 'quota'],
		[new OpenAIError('x', 404, 'No such model'), 'rejected the request'],
		[new OpenAIError('x', 503, ''), 'server error'],
		[new DOMException('slow', 'TimeoutError'), 'did not respond in time'],
		[new OpenAIError('x', 0, 'socket hang up'), 'Could not reach'],
		[new KeyStoreError(), 'AI key settings'],
		[new Error('boom'), 'unexpected']
	])('classifies %s', (err, words) => {
		expect(describeOpenAIFailure(err)).toContain(words);
	});

	it("shows upstream's words without secrets or account ids", () => {
		const text = describeOpenAIFailure(
			new OpenAIError('x', 401, 'Incorrect API key sk-abc***xyz for org-123')
		);
		expect(text).toContain('Incorrect API key');
		expect(text).not.toMatch(/sk-abc|org-123/);
	});
});

describe('getEnabledOpenAIKey', () => {
	it('throws when KV fails instead of reading "not configured"', async () => {
		await expect(getEnabledOpenAIKey({ env: { KV: deadKV() } } as any)).rejects.toBeInstanceOf(
			KeyStoreError
		);
	});

	it('skips a corrupt record, but reports it when nothing else works', async () => {
		const KV = kvWith({ id: 'bad' }, key);
		const get = KV.get.getMockImplementation()!;
		KV.get.mockImplementation(async (k: string) => (k === 'ai_key:bad' ? '{' : get(k)));
		expect((await getEnabledOpenAIKey({ env: { KV } } as any))?.id).toBe('k1');
		KV.get.mockImplementation(async (k: string) =>
			k === 'ai_keys_list' ? '["bad"]' : '{'
		);
		await expect(getEnabledOpenAIKey({ env: { KV } } as any)).rejects.toBeInstanceOf(
			KeyStoreError
		);
	});

	it('reports a sealed key that cannot be opened', async () => {
		const KV = kvWith({ ...key, apiKey: 'enc:v1:nothing:here' });
		const { isSecretEnvelope } = await import('../../src/lib/server/secret-box');
		expect(typeof isSecretEnvelope).toBe('function');
		const sealedPlatform = { env: { KV, ENCRYPTION_KEY: btoa('a'.repeat(32)) } } as any;
		const { sealSecret } = await import('../../src/lib/server/secret-store');
		const sealed = await sealSecret(sealedPlatform, 'ai-key', 'k1', 'sk-x');
		const unreadable = kvWith({ ...key, apiKey: sealed });
		await expect(getEnabledOpenAIKey({ env: { KV: unreadable } } as any)).rejects.toBeInstanceOf(
			KeyStoreError
		);
	});

	it('picks a voice-enabled key for voice', async () => {
		const KV = kvWith(key, { ...key, id: 'k2', voiceEnabled: true });
		expect((await getEnabledOpenAIKey({ env: { KV } } as any, undefined, { voice: true }))?.id).toBe(
			'k2'
		);
	});
});

describe('upstream deadlines', () => {
	it('aborts a stream that goes quiet and cancels the upstream body', async () => {
		vi.useFakeTimers();
		const { response, cancel } = upstream(['data: {"choices":[{"delta":{"content":"a"}}]}\n'], {
			hang: true
		});
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
		const run = drain(streamChatCompletion('sk', [], { idleTimeoutMs: 1000 }));
		const failed = expect(run).rejects.toMatchObject({ name: 'TimeoutError' });
		await vi.advanceTimersByTimeAsync(1500);
		await failed;
		expect(cancel).toHaveBeenCalled();
	});

	it('aborts a request that never answers', async () => {
		vi.useFakeTimers();
		const fetchMock = vi.fn().mockReturnValue(new Promise(() => {}));
		vi.stubGlobal('fetch', fetchMock);
		const failed = expect(
			drain(streamChatCompletion('sk', [], { idleTimeoutMs: 1000 }))
		).rejects.toMatchObject({ name: 'TimeoutError' });
		await vi.advanceTimersByTimeAsync(1500);
		await failed;
		expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
	});

	it('does not start when the caller has already left', async () => {
		vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})));
		const gone = new AbortController();
		gone.abort();
		await expect(drain(streamChatCompletion('sk', [], { signal: gone.signal }))).rejects.toThrow();
	});

	it('reports a network failure as unreachable', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
		await expect(drain(streamChatCompletion('sk', []))).rejects.toMatchObject({
			upstreamStatus: 0
		});
		await expect(createRealtimeSession('sk')).rejects.toMatchObject({ upstreamStatus: 0 });
	});

	it("carries upstream's words from an error response", async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json({ error: { message: 'Quota gone' } }, { status: 429 }))
		);
		await expect(drain(streamChatCompletion('sk', []))).rejects.toMatchObject({
			upstreamStatus: 429,
			upstreamMessage: 'Quota gone'
		});
	});

	it('fails on an error event and on a stream cut short', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(upstream(['data: {"error":{"message":"overloaded"}}\n']).response)
		);
		await expect(drain(streamChatCompletion('sk', []))).rejects.toMatchObject({
			upstreamMessage: 'overloaded'
		});
		vi.stubGlobal(
			'fetch',
			vi
				.fn()
				.mockResolvedValue(upstream(['data: {"choices":[{"delta":{"content":"a"}}]}\n']).response)
		);
		await expect(drain(streamChatCompletion('sk', []))).rejects.toThrow('ended early');
	});

	it('gives the voice session call a deadline', async () => {
		const fetchMock = vi.fn(async () => Response.json({ client_secret: { value: 't' } }));
		vi.stubGlobal('fetch', fetchMock);
		await createRealtimeSession('sk');
		expect((fetchMock.mock.calls[0] as any)[1].signal).toBeInstanceOf(AbortSignal);
	});
});

describe('POST /api/chat/stream', () => {
	const done = 'data: [DONE]\n\n';

	it('sends the time zone to the model and ends with [DONE]', async () => {
		const fetchMock = vi.fn().mockResolvedValue(upstream(['data: [DONE]\n']).response);
		vi.stubGlobal('fetch', fetchMock);
		const response = await stream(chatEvent({ ...hello, timeZone: 'Europe/Paris' }));
		expect(await response.text()).toBe(done);
		const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
		expect(sent.messages[0].content).toContain('Europe/Paris');
	});

	it('sends a classified error, then [DONE]', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json({ error: { message: 'Quota gone' } }, { status: 429 }))
		);
		const text = await (await stream(chatEvent(hello))).text();
		const [first, second] = text.split('\n\n');
		expect(JSON.parse(first.slice(6)).error).toContain('Quota gone');
		expect(`${second}\n\n`).toBe(done);
	});

	it('cancels the upstream call when the reader cancels', async () => {
		const { response: up, cancel } = upstream(
			['data: {"choices":[{"delta":{"content":"a"}}]}\n'],
			{ hang: true }
		);
		const fetchMock = vi.fn().mockResolvedValue(up);
		vi.stubGlobal('fetch', fetchMock);
		const reader = (await stream(chatEvent(hello))).body!.getReader();
		await reader.read();
		await reader.cancel();
		await vi.waitFor(() => expect(cancel).toHaveBeenCalled());
		expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
	});

	it('cancels the upstream call when the request aborts', async () => {
		const client = new AbortController();
		const fetchMock = vi.fn().mockReturnValue(new Promise(() => {}));
		vi.stubGlobal('fetch', fetchMock);
		const response = await stream(chatEvent(hello, kvWith(key), client.signal));
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
		client.abort();
		await response.text();
		expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
	});

	it.each([
		['{', 400],
		['null', 400],
		[{ messages: [{ role: 'system', content: 'x' }] }, 400]
	])('answers %j with %i', async (body, status) => {
		await expect(stream(chatEvent(body))).rejects.toMatchObject({ status });
	});

	it('does not call a KV failure "no key configured"', async () => {
		for (const call of [stream(chatEvent(hello, deadKV())), voice(chatEvent(hello, deadKV()))]) {
			await expect(call).rejects.toMatchObject({
				status: 503,
				body: { message: expect.stringContaining('Could not read') }
			});
		}
		await expect(models(chatEvent(hello, deadKV()))).rejects.toMatchObject({ status: 503 });
	});

	it('gives the voice route upstream words', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json({ error: { message: 'No access' } }, { status: 403 }))
		);
		await expect(
			voice(chatEvent(hello, kvWith({ ...key, voiceEnabled: true })))
		).rejects.toMatchObject({
			status: 502,
			body: { message: expect.stringContaining('No access') }
		});
	});
});
