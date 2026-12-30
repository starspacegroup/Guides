import { requireOwner } from '$lib/server/auth-guards';
import {
	aiKeySpec,
	redactRecord,
	rethrowSecretError,
	sealRecordSecret
} from '$lib/server/secret-store';
import { error, isHttpError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// GET - List all AI keys
export const GET: RequestHandler = async ({ platform, locals }) => {
	requireOwner(locals);

	try {
		if (!platform?.env?.KV) {
			return json({ keys: [] });
		}

		// Get list of key IDs
		const keysList = await platform.env.KV.get('ai_keys_list');
		if (!keysList) {
			return json({ keys: [] });
		}

		const keyIds = JSON.parse(keysList);
		const keys = [];

		// Fetch each key
		for (const keyId of keyIds) {
			const keyData = await platform.env.KV.get(`ai_key:${keyId}`);
			if (keyData) {
				// Never the key itself: only whether there is one, and its last four characters
				keys.push(redactRecord(JSON.parse(keyData), aiKeySpec(keyId)));
			}
		}

		return json({ keys });
	} catch (err) {
		console.error('Failed to fetch AI keys:', err);
		throw error(500, 'Failed to fetch AI provider keys');
	}
};

// POST - Create new AI key
export const POST: RequestHandler = async ({ request, platform, locals }) => {
	requireOwner(locals);

	try {
		const data = await request.json();

		// Validate required fields
		if (!data.name || !data.apiKey) {
			throw error(400, 'Missing required fields');
		}

		if (!platform?.env?.KV) {
			throw error(500, 'KV storage not available');
		}

		// Generate unique ID
		const id = crypto.randomUUID();
		const createdAt = new Date().toISOString();

		const newKey = {
			id,
			name: data.name,
			provider: data.provider,
			// Support both single model and models array for backwards compatibility
			models: data.models || (data.model ? [data.model] : []),
			enabled: data.enabled !== undefined ? data.enabled : true, // Default to enabled
			voiceEnabled: data.voiceEnabled ?? false, // Voice chat disabled by default
			// Support both single voiceModel and voiceModels array
			voiceModels: data.voiceModels || (data.voiceModel ? [data.voiceModel] : []),
			createdAt
		};

		// Store in KV
		const stored = await sealRecordSecret(platform, newKey, aiKeySpec(id), String(data.apiKey));
		await platform.env.KV.put(`ai_key:${id}`, JSON.stringify(stored));

		// Update the list of key IDs
		const keysList = await platform.env.KV.get('ai_keys_list');
		const keyIds = keysList ? JSON.parse(keysList) : [];
		keyIds.push(id);
		await platform.env.KV.put('ai_keys_list', JSON.stringify(keyIds));

		return json({ success: true, key: redactRecord(stored, aiKeySpec(id)) });
	} catch (err) {
		if (isHttpError(err)) throw err;
		rethrowSecretError(err);
		console.error('Failed to create AI key:', err);
		throw error(500, 'Failed to create AI provider key');
	}
};
