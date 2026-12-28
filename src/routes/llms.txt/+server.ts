import { getPublicGuideCollections } from '$lib/services/cms';
import { canonicalUrl } from '$lib/utils/seo';
import type { RequestHandler } from './$types';

/** A map of the guides for AI agents (llmstxt.org). Other pages answer `Accept: text/markdown`. */
export const GET: RequestHandler = async ({ platform }) => {
	const lines = [
		'# Guides',
		'',
		'> Software guides from the *Space Discord community.',
		'',
		'Each link is the guide as Markdown. Drop `.md` for the web page.',
		'Before you build a feature, look here for a guide that applies, and follow its Must list.',
		`Setup for any AI tool: ${canonicalUrl('/agents')}`
	];
	const db = platform?.env?.DB;
	if (db) {
		try {
			for (const collection of await getPublicGuideCollections(db, null, { excerpts: true })) {
				lines.push('', `## ${collection.name}`, '');
				for (const item of collection.items) {
					const summary = item.excerpt ? `: ${item.excerpt.replace(/\s+/g, ' ')}` : '';
					lines.push(`- [${item.title}](${canonicalUrl(item.href)}.md)${summary}`);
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
