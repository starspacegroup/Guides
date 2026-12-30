/**
 * Dynamic CMS Content Item Page - Server Load
 *
 * Handles /{contentType}/{slug} routes (e.g., /blog/my-first-post).
 * Matches both system (registry) and user-created content types from the DB.
 */
import {
	getContentItemBySlug,
	getContentTypeBySlug,
	getItemTags,
	isContentTypeSlug,
	syncContentTypes
} from '$lib/services/cms';
import { publicContentType, publicItem, publicTag } from '$lib/server/public-content';
import { enhanceGuideItem } from '$lib/cms/guideEnhancements';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, platform, locals }) => {
	const typeSlug = params.contentType;
	const itemSlug = params.slug;

	const db = platform?.env?.DB;
	if (!db) {
		throw error(500, 'Database not available');
	}

	// Ensure content types are synced
	await syncContentTypes(db);

	// Check if this slug exists in DB (covers both system and user-created types)
	const exists = await isContentTypeSlug(db, typeSlug);
	if (!exists) {
		throw error(404, 'Not found');
	}

	const contentType = await getContentTypeBySlug(db, typeSlug);
	if (!contentType) {
		throw error(404, 'Content type not found');
	}
	if (contentType.visibility !== 'public' || contentType.settings.isPublic === false) {
		throw error(404, 'Not found');
	}

	const item = await getContentItemBySlug(db, contentType.id, itemSlug);
	if (!item) {
		throw error(404, 'Content not found');
	}
	const enhancedItem = enhanceGuideItem(contentType.slug, item);

	// Only show published items on public routes
	if (enhancedItem.status !== 'published') {
		throw error(404, 'Content not found');
	}

	// Counted against this guide by the page-view hook.
	if (locals) locals.viewedContentId = item.id;

	// Get tags if the type supports them
	const tags = contentType.settings.hasTags ? await getItemTags(db, item.id) : [];

	const publicType = publicContentType(contentType);
	return {
		contentType: publicType,
		item: publicItem(enhancedItem, publicType),
		tags: tags.map(publicTag)
	};
};
