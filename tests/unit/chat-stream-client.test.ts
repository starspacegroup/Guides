import { cleanup, fireEvent, render } from '@testing-library/svelte';
import fc from 'fast-check';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ChatInterface from '../../src/lib/components/ChatInterface.svelte';
import { readChatStream } from '../../src/lib/components/chat/sse';
import { currentMessages } from '../../src/lib/stores/chatHistory';
import { isHeld } from '../../src/lib/updates/guards';

function streamOf(chunks: Uint8Array[]) {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			chunks.forEach((chunk) => controller.enqueue(chunk));
			controller.close();
		}
	});
}
const bytes = (text: string) => new TextEncoder().encode(text);
const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
const reply = (wire: string) =>
	({ ok: true, status: 200, body: streamOf([bytes(wire)]) }) as Response;

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe('readChatStream', () => {
	it('gives the same reply however the bytes are split', async () => {
		const usage = { inputTokens: 1, outputTokens: 2, totalCost: 0, model: 'm', displayName: 'M' };
		const wire = bytes(
			event({ content: 'héllo ' }) + event({ content: '👋' }) + event({ usage }) + 'data: [DONE]\n\n'
		);
		await fc.assert(
			fc.asyncProperty(fc.array(fc.nat(wire.length), { maxLength: 8 }), async (cuts) => {
				const at = [0, ...cuts.sort((a, b) => a - b), wire.length];
				const chunks = at.slice(1).map((end, i) => wire.slice(at[i], end));
				const seen: string[] = [];
				const reply = await readChatStream(streamOf(chunks), (text) => seen.push(text));
				expect(reply).toEqual({ content: 'héllo 👋', usage });
				expect(seen.at(-1)).toBe('héllo 👋');
			})
		);
	});

	it('fails on an error event and on a stream with no terminator', async () => {
		await expect(
			readChatStream(streamOf([bytes(event({ content: 'a' }) + event({ error: 'Stream failed' }))]))
		).rejects.toThrow('Stream failed');
		await expect(readChatStream(streamOf([bytes(event({ content: 'a' }))]))).rejects.toThrow(
			/cut off/
		);
	});

	it('skips a line that is not JSON', async () => {
		const reply = await readChatStream(
			streamOf([bytes('data: {oops\n' + event({ content: 'ok' }) + 'data: [DONE]')])
		);
		expect(reply.content).toBe('ok');
	});
});

describe('ChatInterface', () => {
	async function send(response: () => Promise<Response> | Response) {
		const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
			url === '/api/chat/stream' ? response() : new Response('{}', { status: 404 })
		);
		vi.stubGlobal('fetch', fetchMock);
		const view = render(ChatInterface);
		const box = view.container.querySelector('textarea')!;
		await fireEvent.input(box, { target: { value: 'hi' } });
		await fireEvent.click(view.container.querySelector('[aria-label="Send message"]')!);
		const call = () => fetchMock.mock.calls.find(([url]) => url === '/api/chat/stream')!;
		return { ...view, call };
	}

	const settle = () => new Promise((done) => setTimeout(done, 20));

	it('sends the time zone and holds updates while the reply streams', async () => {
		let finish!: (r: Response) => void;
		const view = await send(() => new Promise<Response>((done) => (finish = done)));
		expect(JSON.parse(view.call()[1]!.body as string).timeZone).toBe(
			Intl.DateTimeFormat().resolvedOptions().timeZone
		);
		expect(isHeld(document)).toBe(true);
		finish(reply(event({ content: 'yo' }) + 'data: [DONE]\n\n'));
		await settle();
		expect(isHeld(document)).toBe(false);
		expect(get(currentMessages).at(-1)!.content).toBe('yo');
	});

	it('shows a failed reply and does not save it', async () => {
		const view = await send(
			() => reply(event({ content: 'half' }) + event({ error: 'Stream failed' }))
		);
		await settle();
		await tick();
		expect(view.container.querySelector('[role="alert"]')!.textContent).toContain('Stream failed');
		expect(get(currentMessages).at(-1)!.role).toBe('user');
	});
});
