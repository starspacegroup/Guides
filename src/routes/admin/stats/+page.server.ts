import { requireAdmin } from '$lib/server/auth-guards';
import { loadStatsSummary, parseTrafficWindow, TRAFFIC_WINDOWS } from '$lib/server/stats-summary';
import { readStatsTokenMeta } from '$lib/server/stats-token';
import { pruneViewStats, utcDay } from '$lib/utils/page-views';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Days of counters kept. */
export const STATS_RETENTION_DAYS = 400;

export const load: PageServerLoad = async ({ locals, platform, url }) => {
	const user = requireAdmin(locals);
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'The site database is not available');

	// No scheduler on Pages: retention runs, in bounded batches, when an admin looks.
	const cutoff = utcDay(new Date(Date.now() - STATS_RETENTION_DAYS * 86_400_000));
	await pruneViewStats(db, cutoff).catch(() => null);

	return {
		windows: [...TRAFFIC_WINDOWS],
		summary: await loadStatsSummary(db, parseTrafficWindow(url.searchParams.get('window'))),
		isOwner: user.isOwner,
		token: user.isOwner ? await readStatsTokenMeta(platform?.env?.KV) : null
	};
};
