import { error, json } from '@sveltejs/kit';
import { requireOwner } from '$lib/server/auth-guards';
import { issueStatsToken, readStatsTokenMeta, revokeStatsToken } from '$lib/server/stats-token';
import type { RequestHandler } from './$types';

/**
 * The stats token: lets an external dashboard read the numbers. Owner only on every verb.
 * POST issues (or rotates) and is the only place the plaintext ever appears.
 */
function requireKv(platform: App.Platform | undefined) {
	const kv = platform?.env?.KV;
	if (!kv) throw error(500, 'KV storage not available');
	return kv;
}

// GET — whether a token exists, when it was issued, and its visible prefix.
export const GET: RequestHandler = async ({ locals, platform }) => {
	requireOwner(locals);
	return json({ meta: await readStatsTokenMeta(platform?.env?.KV) });
};

// POST — issue a new token, replacing any existing one. Returns the plaintext
// once; it is not stored and cannot be fetched again.
export const POST: RequestHandler = async ({ locals, platform }) => {
	requireOwner(locals);
	const { token, meta } = await issueStatsToken(requireKv(platform));
	return json({ success: true, secret: token, meta });
};

// DELETE — revoke. The dashboard holding the old token gets 401 on its next read.
export const DELETE: RequestHandler = async ({ locals, platform }) => {
	requireOwner(locals);
	await revokeStatsToken(requireKv(platform));
	return json({ success: true, meta: null });
};
