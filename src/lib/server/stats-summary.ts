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
 * Days are UTC. Every query fails on its own: a database missing a migration loses that list only. A
 * failed query is null, never 0 or an empty list, and `failed` names it.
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
	/** Names of the numbers that could not be read. They read as null below. */
	const unread: string[] = [];
	const failed = (name: string) => (err: unknown) => {
		console.error(`Stats: could not read ${name}:`, err);
		unread.push(name);
		return null;
	};
	const count = (name: string, sql: string) =>
		db
			.prepare(sql)
			.first<{ count: number }>()
			.then((row) => row?.count ?? 0)
			.catch(failed(name));

	const [users, published, drafts, daily, byPath, topContent, referrers, countries] =
		await Promise.all([
			count('members', 'SELECT COUNT(*) as count FROM users'),
			count(
				'published guides',
				"SELECT COUNT(*) as count FROM content_items WHERE status = 'published'"
			),
			count('drafts', "SELECT COUNT(*) as count FROM content_items WHERE status = 'draft'"),
			listDailyViews(db, sinceDay).catch(failed('views per day')),
			listViewsByPath(db, sinceDay).catch(failed('pages')),
			listTopContent(db, sinceDay).catch(failed('top guides')),
			listReferrers(db, sinceDay).catch(failed('referrers')),
			listCountries(db, sinceDay).catch(failed('countries'))
		]);
	const [os, browsers, devices, languages, classes, usage] = await Promise.all([
		listDimension(db, 'os', sinceDay).catch(failed('systems')),
		listDimension(db, 'browser', sinceDay).catch(failed('browsers')),
		listDimension(db, 'device', sinceDay).catch(failed('devices')),
		listDimension(db, 'language', sinceDay).catch(failed('languages')),
		listTrafficSplit(db, sinceDay).catch(failed('visitor classes')),
		getUsage(db, now)
			.then((u) => ({ ...u, projection: projectUsage(u, now) }))
			.catch(failed('requests'))
	]);

	return {
		trafficWindow,
		failed: unread,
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
