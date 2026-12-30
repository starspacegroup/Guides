import { loadAdminJson, loadTags } from '$lib/server/admin-load';
import { requireAdmin } from '$lib/server/auth-guards';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, fetch, params }) => {
	requireAdmin(locals);
	const typeSlug = params.type;
	const itemId = params.item;
	const isCreateMode = itemId === 'new';

	const typesData = await loadAdminJson(fetch, '/api/cms/types', 'the sections');
	const contentType = typesData.types?.find((type: any) => type.slug === typeSlug);
	if (!contentType) {
		throw error(404, `Content type "${typeSlug}" not found`);
	}

	let item = null;
	if (!isCreateMode) {
		const itemPayload = await loadAdminJson(fetch, `/api/cms/${typeSlug}/${itemId}`, 'the guide');
		item = itemPayload.item ?? null;
	}

	return {
		contentType,
		item,
		...(await loadTags(fetch, contentType)),
		isCreateMode
	};
};
