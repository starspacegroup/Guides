import { createRealtimeSession, getEnabledOpenAIKey } from '$lib/services/openai-chat';
import {
	describeOpenAIFailure,
	KeyStoreError,
	OpenAIError
} from '$lib/services/openai-errors';
import { hitLimits, tooManyRequests, VOICE_LIMITS } from '$lib/server/request-limit';
import type { RequestEvent } from '@sveltejs/kit';
import { error, json } from '@sveltejs/kit';

/**
 * POST /api/chat/voice/session
 * Create ephemeral token for OpenAI Realtime API (voice chat)
 */
export async function POST({ request, platform, locals }: RequestEvent) {
	// Check authentication
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	if (platform?.env?.DB) {
		const limit = await hitLimits(platform.env.DB, VOICE_LIMITS, locals.user.id);
		if (!limit.allowed) return tooManyRequests(limit.retryAfter);
	}

	try {
		// A key with voice on, wherever it is in the list; else any key, to tell 403 from 503.
		const aiKey =
			(await getEnabledOpenAIKey(platform!, undefined, { voice: true })) ??
			(await getEnabledOpenAIKey(platform!));
		if (!aiKey) {
			throw error(503, 'No OpenAI API key configured');
		}

		// Check if voice chat is enabled
		if (!aiKey.voiceEnabled) {
			throw error(403, 'Voice chat is not enabled');
		}

		// Use configured voice model or default
		const voiceModel =
			aiKey.voiceModels?.[0] || aiKey.voiceModel || 'gpt-4o-realtime-preview-2024-12-17';

		// Create realtime session
		const session = await createRealtimeSession(aiKey.apiKey, voiceModel);
		return json({
			token: session.token,
			model: voiceModel
		});
	} catch (err: any) {
		console.error('Voice session error:', err);
		if (err.status) {
			throw err;
		}
		if (err instanceof KeyStoreError) throw error(503, describeOpenAIFailure(err));
		if (err instanceof OpenAIError || err.name === 'TimeoutError') {
			throw error(502, describeOpenAIFailure(err));
		}
		throw error(500, 'Failed to create voice session');
	}
}
