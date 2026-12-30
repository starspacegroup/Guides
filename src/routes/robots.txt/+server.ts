/**
 * /robots.txt - crawl rules only. Cloudflare adds its content-signals block at
 * the edge, so nothing about that belongs here.
 */
import { EXCLUDED_AREAS } from '$lib/utils/public-routes';
import { SITE_ORIGIN } from '$lib/utils/seo';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	const lines = [
		'User-agent: *',
		'Allow: /',
		...EXCLUDED_AREAS.flatMap(({ disallow }) => (disallow ? [`Disallow: ${disallow}`] : [])),
		'',
		`Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
		''
	];
	return new Response(lines.join('\n'), {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
