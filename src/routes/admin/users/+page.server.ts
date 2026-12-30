import { loadAdminJson } from '$lib/server/admin-load';
import { requireAdmin } from '$lib/server/auth-guards';
import { isPiiRevealed, PII_REVEAL_COOKIE } from '$lib/server/pii-mask';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, fetch, cookies }) => {
	const user = requireAdmin(locals);
	const data = await loadAdminJson(fetch, '/api/admin/users', 'the users');
	return {
		users: data.users || [],
		piiRevealed: isPiiRevealed(user, cookies.get(PII_REVEAL_COOKIE))
	};
};
