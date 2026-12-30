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
 * Days are UTC. Every query fails on its own: a database missing a migration loses that list only, and
 * `failed` names it so that no reader takes a missing number for a zero.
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
	/** Names of the numbers that could not be read. They read as 0, null or empty below. */
	const failed: string[] = [];
	const attempt = <T, F>(name: string, query: Promise<T>, fallback: F): Promise<T | F> =>
		query.catch((err) => {
			console.error(`Stats: could not read ${name}:`, err);
			failed.push(name);
			return fallback;
		});
	const count = (name: string, sql: string) =>
		attempt(
			name,
			db
				.prepare(sql)
				.first<{ count: number }>()
				.then((row) => row?.count ?? 0),
			0
		);

	const [users, published, drafts, daily, byPath, topContent, referrers, countries] =
		await Promise.all([
			count('members', 'SELECT COUNT(*) as count FROM users'),
			count(
				'published guides',
				"SELECT COUNT(*) as count FROM content_items WHERE status = 'published'"
			),
			count('drafts', "SELECT COUNT(*) as count FROM content_items WHERE status = 'draft'"),
			attempt('views per day', listDailyViews(db, sinceDay), []),
			attempt('pages', listViewsByPath(db, sinceDay), []),
			attempt('top guides', listTopContent(db, sinceDay), []),
			attempt('referrers', listReferrers(db, sinceDay), []),
			attempt('countries', listCountries(db, sinceDay), [])
		]);
	const [os, browsers, devices, languages, classes, usage] = await Promise.all([
		attempt('systems', listDimension(db, 'os', sinceDay), []),
		attempt('browsers', listDimension(db, 'browser', sinceDay), []),
		attempt('devices', listDimension(db, 'device', sinceDay), []),
		attempt('languages', listDimension(db, 'language', sinceDay), []),
		attempt('visitor classes', listTrafficSplit(db, sinceDay), null),
		attempt(
			'requests',
			getUsage(db, now).then((u) => ({ ...u, projection: projectUsage(u, now) })),
			null
		)
	]);

	return {
		trafficWindow,
		failed,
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
