import { getPublicGuideCollections } from '$lib/services/cms';
import { canonicalUrl } from '$lib/utils/seo';
import type { RequestHandler } from './$types';

/** A map of the guides for AI agents (llmstxt.org). Each page also answers `Accept: text/markdown`. */
export const GET: RequestHandler = async ({ platform }) => {
	const lines = [
		'# Guides',
		'',
		'> Software guides from the *Space Discord community.',
		'',
		'Send `Accept: text/markdown` to get any page as Markdown.'
	];
	const db = platform?.env?.DB;
	if (db) {
		try {
			for (const collection of await getPublicGuideCollections(db, null)) {
				lines.push('', `## ${collection.name}`, '');
				for (const item of collection.items) {
					lines.push(`- [${item.title}](${canonicalUrl(item.href)})`);
				}
			}
		} catch (err) {
			console.error('llms.txt: failed to load content', err);
			return new Response('Temporarily unavailable', {
				status: 503,
				headers: { 'Retry-After': '300', 'Cache-Control': 'no-store' }
			});
		}
	}
	return new Response(`${lines.join('\n')}\n`, {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
