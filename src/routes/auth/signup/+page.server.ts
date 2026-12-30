import { configuredProviders } from '$lib/server/auth-providers';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** The first sign-in with a provider creates the account, so this page offers the same providers. */
export const load: PageServerLoad = async ({ locals, platform }) => {
	if (locals.user) throw redirect(302, '/');
	return { configuredProviders: await configuredProviders(platform) };
};
