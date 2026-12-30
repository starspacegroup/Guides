/**
 * Admin CMS Dashboard - Server Load
 *
 * Loads all content types and their item counts.
 */
import { loadAdminJson } from '$lib/server/admin-load';
import { requireAdmin } from '$lib/server/auth-guards';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, fetch }) => {
	requireAdmin(locals);
	const data = await loadAdminJson(fetch, '/api/cms/types', 'the sections');
	return { contentTypes: data.types || [] };
};
