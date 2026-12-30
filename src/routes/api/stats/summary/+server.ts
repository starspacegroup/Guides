import { loadStatsSummary, parseTrafficWindow } from '$lib/server/stats-summary';
import { verifyStatsToken } from '$lib/server/stats-token';
import { SITE_ORIGIN } from '$lib/utils/seo';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * The admin stats as JSON for an external dashboard, authenticated with the owner-issued token
 * (`Authorization: Bearer nks_…`). Read-only aggregate counters. `?window=1|7|30|90`. No CORS
 * headers on purpose: the dashboard proxies this server-side, so a browser never holds the token.
 */
export const GET: RequestHandler = async ({ request, url, platform }) => {
	const kv = platform?.env?.KV;
	const db = platform?.env?.DB;
	if (!kv || !db) throw error(503, 'Stats are not available on this deployment');

	const verdict = await verifyStatsToken(kv, request.headers.get('authorization'));
	if (verdict === 'unavailable') throw error(503, 'The stats token could not be read. Try again.');
	if (verdict === 'missing') {
		throw error(503, 'This site has not issued a stats token. Issue one at /admin/stats.');
	}
	if (verdict === 'invalid') throw error(401, 'Invalid stats token');

	const summary = await loadStatsSummary(db, parseTrafficWindow(url.searchParams.get('window')));
	return json(
		{
			site: { name: 'Guides', url: SITE_ORIGIN },
			generatedAt: new Date().toISOString(),
			...summary
		},
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};
