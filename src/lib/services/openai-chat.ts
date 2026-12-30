import { aiKeySpec, readRecordWithSecret } from '$lib/server/secret-store';
import { KeyStoreError, OpenAIError } from './openai-errors';
/**
 * OpenAI Chat Service
 * Handles streaming text chat and realtime voice chat with OpenAI API
 */

export interface ChatMessage {
	role: 'user' | 'assistant' | 'system';
	content: string;
}

export interface AIKey {
	id: string;
	name: string;
	provider: string;
	apiKey: string;
	enabled: boolean;
	// Text chat models enabled for this key
	models?: string[];
	// Legacy single model field (for backwards compatibility)
	model?: string;
	voiceEnabled?: boolean;
	// Voice models enabled for this key
	voiceModels?: string[];
	// Legacy single voice model field (for backwards compatibility)
	voiceModel?: string;
}

export const CHAT_MODELS = [
	{ id: 'gpt-4o', displayName: 'GPT-4o' },
	{ id: 'gpt-4o-mini', displayName: 'GPT-4o mini' },
	{ id: 'gpt-4o-2024-11-20', displayName: 'GPT-4o (Nov 2024)' },
	{ id: 'gpt-4o-2024-08-06', displayName: 'GPT-4o (Aug 2024)' },
	{ id: 'gpt-4-turbo', displayName: 'GPT-4 Turbo' },
	{ id: 'gpt-4-turbo-2024-04-09', displayName: 'GPT-4 Turbo (Apr 2024)' },
	{ id: 'gpt-4', displayName: 'GPT-4' },
	{ id: 'gpt-3.5-turbo', displayName: 'GPT-3.5 Turbo' },
	{ id: 'gpt-3.5-turbo-0125', displayName: 'GPT-3.5 Turbo (Jan 2025)' },
	{ id: 'o1', displayName: 'o1' },
	{ id: 'o1-2024-12-17', displayName: 'o1 (Dec 2024)' },
	{ id: 'o1-preview', displayName: 'o1 Preview' },
	{ id: 'o1-mini', displayName: 'o1 mini' },
	{ id: 'o1-mini-2024-09-12', displayName: 'o1 mini (Sep 2024)' },
	{ id: 'o3', displayName: 'o3' },
	{ id: 'o3-mini', displayName: 'o3 mini' },
	{ id: 'o4-mini', displayName: 'o4 mini' }
] as const;
const CHAT_MODEL_IDS = new Set<string>(CHAT_MODELS.map(({ id }) => id));

export function getConfiguredChatModels(key: AIKey): string[] {
	return (key.models || (key.model ? [key.model] : [])).filter(
		(model): model is string => typeof model === 'string' && CHAT_MODEL_IDS.has(model)
	);
}

export function selectDefaultChatModel(models: string[]): string | undefined {
	if (models.includes('gpt-4o-mini')) return 'gpt-4o-mini';
	if (models.includes('gpt-4o')) return 'gpt-4o';
	return models[0];
}

export interface RealtimeSessionResponse {
	token: string;
}

export interface StreamChunk {
	type: 'content' | 'usage';
	content?: string;
	usage?: {
		promptTokens: number;
		completionTokens: number;
		totalTokens: number;
	};
	model?: string;
}

/**
 * Get the first enabled OpenAI API key from KV storage.
 * null means none is configured; a key that could not be read throws KeyStoreError.
 */
export async function getEnabledOpenAIKey(
	platform: App.Platform,
	model?: string,
	{ voice = false }: { voice?: boolean } = {}
): Promise<AIKey | null> {
	if (model && !CHAT_MODEL_IDS.has(model)) return null;
	let unreadable = false;
	let keyIds: string[];
	try {
		keyIds = JSON.parse((await platform.env.KV.get('ai_keys_list')) || '[]');
	} catch (err) {
		console.error('Failed to get the AI key list:', err);
		throw new KeyStoreError();
	}

	for (const keyId of keyIds) {
		try {
			const found = await readRecordWithSecret<Record<string, unknown>>(
				platform,
				`ai_key:${keyId}`,
				aiKeySpec(keyId)
			);
			if (!found) continue;
			const key = found.record as unknown as AIKey;
			if (key.provider !== 'openai' || key.enabled === false) continue;
			if (voice && !key.voiceEnabled) continue;
			if (model && !getConfiguredChatModels(key).includes(model)) continue;
			if (key.apiKey) return key;
			if (found.status === 'undecryptable') unreadable = true;
		} catch (err) {
			console.error(`Failed to get OpenAI key ${keyId}:`, err);
			unreadable = true;
		}
	}

	if (unreadable) throw new KeyStoreError();
	return null;
}

/** Longest wait for OpenAI to answer, and between two chunks of an answer. */
export const STREAM_IDLE_TIMEOUT_MS = 60_000;
const SESSION_TIMEOUT_MS = 8_000;

const timedOut = () => new DOMException('OpenAI did not respond in time', 'TimeoutError');

/** `work`, or the signal's reason as soon as it aborts. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const abort = () => reject(signal.reason);
		if (signal.aborted) abort();
		else signal.addEventListener('abort', abort, { once: true });
		work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
	});
}

/** fetch with a deadline; no answer at all is reported as status 0. */
async function callOpenAI(url: string, apiKey: string, body: unknown, signal: AbortSignal) {
	try {
		return await unlessAborted(
			fetch(url, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${apiKey}`
				},
				body: JSON.stringify(body),
				signal
			}),
			signal
		);
	} catch (err) {
		if (signal.aborted) throw signal.reason;
		throw new OpenAIError('OpenAI request failed', 0, (err as Error).message);
	}
}

/** The `error.message` of an OpenAI error body, or the body itself. */
async function upstreamWords(response: Response): Promise<string> {
	const text = await response.text?.().catch(() => '');
	try {
		return JSON.parse(text || '').error?.message || text || response.statusText || '';
	} catch {
		return text || response.statusText || '';
	}
}

/**
 * Stream chat completion from OpenAI API
 * Yields content chunks and finally a usage chunk with token counts
 */
export async function* streamChatCompletion(
	apiKey: string,
	messages: ChatMessage[],
	options: {
		model?: string;
		temperature?: number;
		maxTokens?: number;
		/** Aborts the upstream call, for when the client has gone. */
		signal?: AbortSignal;
		idleTimeoutMs?: number;
	} = {}
): AsyncGenerator<StreamChunk, void, unknown> {
	const { model = 'gpt-4o', temperature = 0.7, maxTokens = 2048, signal } = options;
	const idleTimeoutMs = options.idleTimeoutMs ?? STREAM_IDLE_TIMEOUT_MS;

	// An idle deadline, not a total one: a long answer may take minutes.
	const upstream = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const restartDeadline = () => {
		clearTimeout(timer);
		timer = setTimeout(() => upstream.abort(timedOut()), idleTimeoutMs);
	};
	const clientGone = () => upstream.abort(signal?.reason);
	if (signal?.aborted) clientGone();
	else signal?.addEventListener('abort', clientGone, { once: true });

	let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
	try {
		if (upstream.signal.aborted) throw upstream.signal.reason;
		restartDeadline();
		const response = await callOpenAI(
			'https://api.openai.com/v1/chat/completions',
			apiKey,
			{
				model,
				messages,
				temperature,
				max_tokens: maxTokens,
				stream: true,
				stream_options: { include_usage: true }
			},
			upstream.signal
		);

		if (!response.ok) {
			throw new OpenAIError(
				`OpenAI API error: ${response.status} ${response.statusText}`,
				response.status,
				await unlessAborted(upstreamWords(response), upstream.signal)
			);
		}

		reader = response.body?.getReader();
		if (!reader) {
			throw new Error('No response body');
		}

		const decoder = new TextDecoder();
		let buffer = '';
		let complete = false;

		while (true) {
			restartDeadline();
			const { done, value } = await unlessAborted(reader.read(), upstream.signal);
			if (done) break;

			buffer += decoder.decode(value, { stream: true });
			const lines = buffer.split('\n');
			buffer = lines.pop() || '';

			for (const line of lines) {
				const trimmed = line.trim();
				if (trimmed === 'data: [DONE]') {
					complete = true;
					continue;
				}
				if (!trimmed.startsWith('data: ')) continue;

				let json;
				try {
					json = JSON.parse(trimmed.slice(6));
				} catch (err) {
					console.error('Failed to parse SSE line:', trimmed, err);
					continue;
				}

				if (json.error) {
					throw new OpenAIError('OpenAI stream error', 500, json.error.message || '');
				}
				if (json.choices?.[0]?.finish_reason) complete = true;

				// Check for usage data (comes in the final chunk)
				if (json.usage) {
					complete = true;
					yield {
						type: 'usage',
						usage: {
							promptTokens: json.usage.prompt_tokens,
							completionTokens: json.usage.completion_tokens,
							totalTokens: json.usage.total_tokens
						},
						model: json.model || model
					};
				}

				// Check for content delta
				const content = json.choices?.[0]?.delta?.content;
				if (content) {
					yield { type: 'content', content };
				}
			}
		}

		if (!complete) {
			throw new OpenAIError('OpenAI stream ended early', 500, 'the answer was cut off');
		}
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener('abort', clientGone);
		reader?.cancel?.().catch(() => {});
	}
}

/**
 * Create ephemeral token for OpenAI Realtime API (voice chat)
 */
export async function createRealtimeSession(
	apiKey: string,
	model: string = 'gpt-4o-realtime-preview-2024-12-17'
): Promise<RealtimeSessionResponse> {
	const deadline = new AbortController();
	const timer = setTimeout(() => deadline.abort(timedOut()), SESSION_TIMEOUT_MS);
	try {
		return await requestRealtimeSession(apiKey, model, deadline.signal);
	} finally {
		clearTimeout(timer);
	}
}

async function requestRealtimeSession(
	apiKey: string,
	model: string,
	signal: AbortSignal
): Promise<RealtimeSessionResponse> {
	const response = await callOpenAI(
		'https://api.openai.com/v1/realtime/sessions',
		apiKey,
		{ model, voice: 'alloy' },
		signal
	);

	if (!response.ok) {
		const words = await unlessAborted(upstreamWords(response), signal);
		console.error('Failed to create realtime session:', response.status, words);
		throw new OpenAIError(
			`Failed to create realtime session: ${response.status} - ${words}`,
			response.status,
			words
		);
	}

	const data = (await unlessAborted(response.json(), signal)) as {
		client_secret?: { value?: string };
	};
	if (!data.client_secret?.value) {
		console.error('Invalid response from realtime sessions API: missing client_secret');
		throw new Error('Invalid response: missing client_secret');
	}

	return {
		token: data.client_secret.value
	};
}

/**
 * Format messages for OpenAI API
 */
export function formatMessagesForOpenAI(
	messages: Array<{ id: string; role: string; content: string; timestamp: Date }>,
	options: { includeSystem?: boolean } = {}
): ChatMessage[] {
	const { includeSystem = true } = options;

	return messages
		.filter((msg) => {
			if (!includeSystem && msg.role === 'system') {
				return false;
			}
			return msg.role === 'user' || msg.role === 'assistant' || msg.role === 'system';
		})
		.map((msg) => ({
			role: msg.role as 'user' | 'assistant' | 'system',
			content: msg.content
		}));
}
