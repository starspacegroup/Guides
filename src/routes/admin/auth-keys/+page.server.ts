import { loadAdminJson } from '$lib/server/admin-load';
import { requireOwner } from '$lib/server/auth-guards';
import type { PageServerLoad } from './$types';

/** Owner only, like the API behind it. */
export const load: PageServerLoad = async ({ locals, fetch }) => {
	requireOwner(locals);
	const data = await loadAdminJson(fetch, '/api/admin/auth-keys', 'the keys');
	return { keys: data.keys || [] };
};
