import { SKILL } from '$lib/agents/snippets';
import type { RequestHandler } from './$types';

/** The skill file that /agents tells people to download. */
export const GET: RequestHandler = () =>
	new Response(SKILL, {
		headers: {
			'Content-Type': 'text/markdown; charset=utf-8',
			'Cache-Control': 'public, max-age=3600'
		}
	});
