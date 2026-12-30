import {
	listCountries,
	listDailyViews,
	listDimension,
	listReferrers,
	listTopContent,
	listTrafficSplit,
	listViewsByPath,
	utcDay
} from '$lib/utils/page-views';
import { getUsage, projectUsage } from '$lib/utils/usage';
import type { D1Database } from '@cloudflare/workers-types';

/**
 * The numbers behind /admin/stats and /api/stats/summary, assembled once so the two never disagree.
 * Days are UTC. Every query fails soft: a database missing a migration loses that list only. A failed
 * query is null, never 0 or an empty list, so nobody reads "could not ask" as "there is none".
 */

export const TRAFFIC_WINDOWS = [1, 7, 30, 90] as const;
export type TrafficWindow = (typeof TRAFFIC_WINDOWS)[number];

/** A window from a query string, or the 30-day default for anything else. */
export function parseTrafficWindow(raw: string | null | undefined): TrafficWindow {
	const requested = Number(raw);
	return (TRAFFIC_WINDOWS as readonly number[]).includes(requested)
		? (requested as TrafficWindow)
		: 30;
}

export async function loadStatsSummary(
	db: D1Database,
	trafficWindow: TrafficWindow,
	now: Date = new Date()
) {
	// "1 day" is today so far (UTC); wider windows include today.
	const sinceDay = utcDay(new Date(now.getTime() - (trafficWindow - 1) * 86_400_000));
	const failed = (err: unknown) => {
		console.error('stats query failed:', err);
		return null;
	};
	const count = (sql: string) =>
		db
			.prepare(sql)
			.first<{ count: number }>()
			.then((row) => row?.count ?? 0)
			.catch(failed);

	const [users, published, drafts, daily, byPath, topContent, referrers, countries] =
		await Promise.all([
			count('SELECT COUNT(*) as count FROM users'),
			count("SELECT COUNT(*) as count FROM content_items WHERE status = 'published'"),
			count("SELECT COUNT(*) as count FROM content_items WHERE status = 'draft'"),
			listDailyViews(db, sinceDay).catch(failed),
			listViewsByPath(db, sinceDay).catch(failed),
			listTopContent(db, sinceDay).catch(failed),
			listReferrers(db, sinceDay).catch(failed),
			listCountries(db, sinceDay).catch(failed)
		]);
	const [os, browsers, devices, languages, classes, usage] = await Promise.all([
		listDimension(db, 'os', sinceDay).catch(failed),
		listDimension(db, 'browser', sinceDay).catch(failed),
		listDimension(db, 'device', sinceDay).catch(failed),
		listDimension(db, 'language', sinceDay).catch(failed),
		listTrafficSplit(db, sinceDay).catch(failed),
		getUsage(db, now)
			.then((u) => ({ ...u, projection: projectUsage(u, now) }))
			.catch(failed)
	]);

	return {
		trafficWindow,
		totals: { users, published, drafts },
		traffic: {
			daily,
			byPath,
			topContent,
			/** Who the views probably came from; every list here is real visitors only. */
			classes,
			referrers,
			countries,
			audience: { os, browsers, devices, languages }
		},
		usage
	};
}

export type StatsSummary = Awaited<ReturnType<typeof loadStatsSummary>>;
