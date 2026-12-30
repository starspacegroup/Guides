/**
 * Every page on the site, listed once. /sitemap.xml and /robots.txt are built
 * from this, and tests/unit/public-routes.test.ts fails on a page in
 * src/routes that is in neither list.
 */

/** Fixed public pages, advertised in the sitemap. */
export const PUBLIC_PAGES = ['/', '/agents', '/privacy', '/terms'] as const;

/** Public pages whose addresses come from the database; the sitemap lists their content. */
export const CONTENT_PAGES = ['/[contentType]', '/[contentType]/[slug]'] as const;

/**
 * Areas left out of the sitemap: these paths and everything under them.
 * `disallow` is the robots.txt rule, or null to leave crawling open.
 */
export const EXCLUDED_AREAS: ReadonlyArray<{ path: string; disallow: string | null }> = [
	{ path: '/admin', disallow: '/admin/' },
	{ path: '/api', disallow: '/api/' },
	{ path: '/auth', disallow: '/auth/' },
	{ path: '/cdn-cgi', disallow: '/cdn-cgi/' },
	// Signed-in only; it redirects everyone else.
	{ path: '/chat', disallow: null },
	{ path: '/profile', disallow: '/profile' },
	{ path: '/reset', disallow: '/reset' },
	// A visitor's own preferences; nothing to index.
	{ path: '/settings', disallow: null },
	{ path: '/setup', disallow: '/setup' }
];

/** True when a pathname belongs to an excluded area. */
export function isPrivatePath(pathname: string): boolean {
	return EXCLUDED_AREAS.some(({ path }) => pathname === path || pathname.startsWith(`${path}/`));
}
