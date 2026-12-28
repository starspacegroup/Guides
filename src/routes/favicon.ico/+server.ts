import type { RequestHandler } from './$types';

/** Browsers ask for /favicon.ico whatever the page says: send them to the icon instead of a 404. */
export const GET: RequestHandler = () =>
	new Response(null, {
		status: 301,
		headers: { location: '/favicon.svg', 'cache-control': 'public, max-age=86400' }
	});
