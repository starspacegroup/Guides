import {
	formatMessagesForOpenAI,
	getEnabledOpenAIKey,
	streamChatCompletion
} from '$lib/services/openai-chat';
import { buildChatContext, ChatInputError } from '$lib/services/openai-context';
import { describeOpenAIFailure, KeyStoreError } from '$lib/services/openai-errors';
import { CHAT_LIMITS, hitLimits, tooManyRequests } from '$lib/server/request-limit';
import { calculateCost, getModelDisplayName } from '$lib/utils/cost';
import type { RequestEvent } from '@sveltejs/kit';
import { error } from '@sveltejs/kit';

/**
 * POST /api/chat/stream
 * Stream chat responses from OpenAI
 */
export async function POST({ request, platform, locals }: RequestEvent) {
	// Check authentication
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	if (platform?.env?.DB) {
		const limit = await hitLimits(platform.env.DB, CHAT_LIMITS, locals.user.id);
		if (!limit.allowed) return tooManyRequests(limit.retryAfter);
	}

	try {
		// Parse request body
		const body = await request.json().catch(() => null);
		if (!body) throw error(400, 'Invalid request body');
		const { messages, model: requestedModel, timeZone } = body;

		// Validate messages
		if (!Array.isArray(messages) || messages.length === 0) {
			throw error(400, 'Invalid messages format');
		}
		if (requestedModel !== undefined && (typeof requestedModel !== 'string' || !requestedModel)) {
			throw error(400, 'Invalid model');
		}

		// Get enabled OpenAI key
		const aiKey = await getEnabledOpenAIKey(platform!, requestedModel);
		if (!aiKey && requestedModel) throw error(400, 'Unknown or disabled model');
		if (!aiKey) {
			throw error(503, 'No OpenAI API key configured');
		}

		// Use requested model or default to gpt-4o
		const configuredModels = aiKey.models || (aiKey.model ? [aiKey.model] : ['gpt-4o']);
		const model =
			requestedModel ||
			(configuredModels.includes('gpt-4o-mini')
				? 'gpt-4o-mini'
				: configuredModels.includes('gpt-4o')
					? 'gpt-4o'
					: configuredModels[0]);
		if (!model) throw error(503, 'No chat models configured');

		// Server time context first; client system messages are refused.
		const formattedMessages = buildChatContext(formatMessagesForOpenAI(messages), timeZone);

		// Aborted when the client goes away, so nobody pays for unread output.
		const gone = new AbortController();
		const abort = () => gone.abort(request.signal?.reason);
		if (request.signal?.aborted) abort();
		else request.signal?.addEventListener('abort', abort, { once: true });

		// Create a ReadableStream for Server-Sent Events
		const stream = new ReadableStream({
			cancel() {
				gone.abort();
			},
			async start(controller) {
				const encoder = new TextEncoder();
				const send = (data: string) => {
					// Nothing can be written once the reader has cancelled.
					try {
						controller.enqueue(encoder.encode(`data: ${data}\n\n`));
					} catch {
						gone.abort();
					}
				};

				try {
					// Stream chat completion with selected model
					for await (const chunk of streamChatCompletion(aiKey.apiKey, formattedMessages, {
						model,
						signal: gone.signal
					})) {
						if (chunk.type === 'content' && chunk.content) {
							// Send content as SSE
							send(JSON.stringify({ content: chunk.content }));
						} else if (chunk.type === 'usage' && chunk.usage) {
							// Calculate cost and send usage data
							const model = chunk.model || 'gpt-4o';
							const costResult = calculateCost(
								model,
								chunk.usage.promptTokens,
								chunk.usage.completionTokens
							);

							const usageData = JSON.stringify({
								usage: {
									inputTokens: chunk.usage.promptTokens,
									outputTokens: chunk.usage.completionTokens,
									totalCost: costResult.totalCost,
									model: model,
									displayName: getModelDisplayName(model)
								}
							});
							send(usageData);
						}
					}

				} catch (err) {
					if (!gone.signal.aborted) {
						console.error('Streaming error:', err);
						send(JSON.stringify({ error: describeOpenAIFailure(err) }));
					}
				} finally {
					if (!gone.signal.aborted) send('[DONE]');
					request.signal?.removeEventListener('abort', abort);
					try {
						controller.close();
					} catch {
						// Already cancelled by the reader.
					}
				}
			}
		});

		// Return streaming response
		return new Response(stream, {
			headers: {
				'Content-Type': 'text/event-stream',
				'Cache-Control': 'no-cache',
				Connection: 'keep-alive'
			}
		});
	} catch (err: any) {
		console.error('Chat stream error:', err);
		if (err.status) {
			throw err;
		}
		if (err instanceof ChatInputError) throw error(400, err.message);
		if (err instanceof KeyStoreError) throw error(503, describeOpenAIFailure(err));
		throw error(500, 'Failed to stream chat response');
	}
}
