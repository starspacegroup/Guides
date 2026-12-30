import { AccessCore } from '$lib/server/generated/access-core.js';
import { resolveGitHubOwnerId } from './owner-config';

export interface AuthIdentityRecord {
	id: string;
	email: string;
	name: string | null;
	github_login: string | null;
	github_avatar_url: string | null;
	is_admin: number;
}

/**
 * Whether this account is the site owner. Only the numeric GitHub id decides, on the account itself
 * or on its linked GitHub sign-in. A user name never does: it can be renamed, released and claimed by
 * someone else, and an admin can set `github_login` on any row. The rule is proved in
 * dafny/Access.dfy.
 */
export async function resolveOwnerStatus(
	platform: App.Platform | undefined,
	user: Pick<AuthIdentityRecord, 'id' | 'github_login'>
): Promise<boolean> {
	const ownerId = await resolveGitHubOwnerId(platform?.env);
	const decide = AccessCore.__default.IsOwner;
	if (!ownerId) return decide(false, false, false);
	if (user.id === ownerId) return decide(true, true, false);
	if (!platform?.env.DB) return decide(true, false, false);
	const link = await platform.env.DB.prepare(
		'SELECT provider_account_id FROM oauth_accounts WHERE user_id = ? AND provider = ?'
	)
		.bind(user.id, 'github')
		.first<{ provider_account_id: string }>();
	return decide(true, false, link?.provider_account_id === ownerId);
}
