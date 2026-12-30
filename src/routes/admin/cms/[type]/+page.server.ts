/**
 * Admin CMS Content Type Management - Server Load
 *
 * Loads the content type definition and its items.
 */
import { loadAdminJson, loadTags } from '$lib/server/admin-load';
import { requireAdmin } from '$lib/server/auth-guards';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, fetch, params, url }) => {
	requireAdmin(locals);
	const typeSlug = params.type;

	// Load content type info
	const typesData = await loadAdminJson(fetch, '/api/cms/types', 'the sections');
	const contentType = typesData.types?.find((t: any) => t.slug === typeSlug);
	if (!contentType) {
		throw error(404, `Content type "${typeSlug}" not found`);
	}

	// Build query string for items
	const status = url.searchParams.get('status') || '';
	const search = url.searchParams.get('search') || '';
	const page = url.searchParams.get('page') || '1';

	const qp = new URLSearchParams();
	if (status) qp.set('status', status);
	if (search) qp.set('search', search);
	if (page !== '1') qp.set('page', page);
	qp.set('sortBy', url.searchParams.get('sortBy') || 'sort_order');
	qp.set('sortDirection', url.searchParams.get('sortDirection') || 'asc');

	const itemsData = await loadAdminJson(fetch, `/api/cms/${typeSlug}?${qp}`, 'the guides');

	return {
		contentType,
		items: itemsData.items || [],
		...(await loadTags(fetch, contentType)),
		totalItems: itemsData.total || 0,
		totalPages: itemsData.totalPages || 1,
		currentPage: itemsData.page || 1,
		filters: { status, search }
	};
};
