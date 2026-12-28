import { enhanceGuideItem } from '$lib/cms/guideEnhancements';
import { getContentItemBySlug, getContentTypeBySlug, syncContentTypes } from '$lib/services/cms';
import { canonicalUrl } from '$lib/utils/seo';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/** A guide as its own Markdown source, for tools that cannot send `Accept: text/markdown`. */
export const GET: RequestHandler = async ({ params, platform }) => {
	const db = platform?.env?.DB;
	if (!db) throw error(500, 'Database not available');
	await syncContentTypes(db);

	const type = await getContentTypeBySlug(db, params.contentType);
	if (!type || type.visibility !== 'public' || type.settings.isPublic === false) {
		throw error(404, 'Not found');
	}
	const stored = await getContentItemBySlug(db, type.id, params.slug);
	if (!stored) throw error(404, 'Content not found');
	const item = enhanceGuideItem(type.slug, stored);
	if (item.status !== 'published') throw error(404, 'Content not found');

	const { excerpt, body, codeExamples } = item.fields as Record<string, unknown>;
	const url = canonicalUrl(`/${type.slug}/${item.slug}`);
	const parts = [
		`# ${item.title}`,
		excerpt && `> ${excerpt}`,
		`Source: ${url}`,
		body,
		codeExamples
	];

	return new Response(`${parts.filter(Boolean).join('\n\n')}\n`, {
		headers: {
			'Content-Type': 'text/markdown; charset=utf-8',
			'Cache-Control': 'public, max-age=3600',
			'X-Robots-Tag': 'noindex',
			Link: `<${url}>; rel="canonical"`
		}
	});
};
