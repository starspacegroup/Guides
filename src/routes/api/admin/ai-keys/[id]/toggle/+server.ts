import { requireOwner } from '$lib/server/auth-guards';
import {
	aiKeySpec,
	ensureRecordSealed,
	redactRecord,
	rethrowSecretError
} from '$lib/server/secret-store';
import { error, isHttpError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// PATCH - Toggle enabled status
export const PATCH: RequestHandler = async ({ params, request, platform, locals }) => {
	requireOwner(locals);

	try {
		const { id } = params;
		const data = await request.json();

		if (!platform?.env?.KV) {
			throw error(500, 'KV storage not available');
		}

		// Get existing key
		const existingData = await platform.env.KV.get(`ai_key:${id}`);
		if (!existingData) {
			throw error(404, 'Key not found');
		}

		const existing = JSON.parse(existingData);

		// Update enabled status
		const updatedKey = {
			...existing,
			enabled: data.enabled,
			updatedAt: new Date().toISOString()
		};

		// Store updated key
		const stored = await ensureRecordSealed(platform, updatedKey, aiKeySpec(id!));
		await platform.env.KV.put(`ai_key:${id}`, JSON.stringify(stored));

		return json({ success: true, key: redactRecord(stored, aiKeySpec(id!)) });
	} catch (err) {
		if (isHttpError(err)) throw err;
		rethrowSecretError(err);
		console.error('Failed to toggle AI key:', err);
		throw error(500, 'Failed to toggle AI provider key');
	}
};
