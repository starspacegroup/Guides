import { createRedirect, getRedirectByFromPath, normalizeFromPath } from '$lib/server/redirects';
import type { ContentItemParsed, ContentTypeParsed } from '$lib/cms/types';
import type { D1Database } from '@cloudflare/workers-types';

/**
 * When a published guide changes its slug, send the old address to the new one, so shared links
 * keep working. Never throws: the save already happened.
 */
export async function keepOldAddress(
	db: D1Database,
	type: Pick<ContentTypeParsed, 'slug' | 'settings'>,
	before: Pick<ContentItemParsed, 'slug' | 'status'>,
	after: Pick<ContentItemParsed, 'slug'>
): Promise<void> {
	if (before.status !== 'published' || before.slug === after.slug) return;
	const prefix = type.settings.routePrefix || `/${type.slug}`;
	const from = normalizeFromPath(`${prefix}/${before.slug}`);
	const to = normalizeFromPath(`${prefix}/${after.slug}`);
	try {
		// The new address is live now: a redirect away from it, or back to it, is stale.
		await db.prepare('DELETE FROM redirects WHERE from_path = ?').bind(to).run();
		await db.prepare('UPDATE redirects SET to_path = ? WHERE to_path = ?').bind(to, from).run();
		if (!(await getRedirectByFromPath(db, from))) {
			await createRedirect(db, { fromPath: from, toPath: to, status: 301 });
		}
	} catch (err) {
		console.error('Could not add a redirect for a renamed guide:', err);
	}
}
