import { createSession } from '$lib/utils/db';
import { resolveOwnerStatus, type AuthIdentityRecord } from '$lib/utils/auth-identity';
import type { OAuthProvider } from '$lib/utils/oauth-state';
import { buildDatabaseSessionCookieHeader } from '$lib/utils/session';
import type { D1Database } from '@cloudflare/workers-types';

const FIRST_LOGIN_KEY = 'admin_first_login_completed';

/** Locks setup. Written once: KV allows 1,000 writes a day on the free plan. */
async function markFirstLogin(kv: App.Platform['env']['KV']): Promise<void> {
	if ((await kv.get(FIRST_LOGIN_KEY)) !== 'true') await kv.put(FIRST_LOGIN_KEY, 'true');
}

export async function finalizeOAuthLogin(options: {
	db: D1Database;
	platform: App.Platform;
	url: URL;
	userId: string;
	currentSessionToken?: string;
	linkedProvider?: OAuthProvider;
}): Promise<Response> {
	const user = await options.db
		.prepare(
			'SELECT id, email, name, github_login, github_avatar_url, is_admin FROM users WHERE id = ?'
		)
		.bind(options.userId)
		.first<AuthIdentityRecord>();
	if (!user) throw new Error('OAuth user missing');
	try {
		await options.db
			.prepare('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?')
			.bind(user.id)
			.run();
	} catch {
		// Never stop someone signing in over the "last sign-in" note.
	}
	const isOwner = await resolveOwnerStatus(options.platform, user);
	// Before the sessions change, so a KV failure leaves the old session working.
	if (isOwner) await markFirstLogin(options.platform.env.KV);
	const session = await createSession(options.db, user.id, 7, options.currentSessionToken);
	const destination = options.linkedProvider
		? `/profile?linked=${options.linkedProvider}`
		: isOwner || user.is_admin === 1
			? '/admin'
			: '/';
	return new Response(null, {
		status: 302,
		headers: {
			Location: new URL(destination, options.url.origin).toString(),
			'Set-Cookie': await buildDatabaseSessionCookieHeader(
				session.token,
				options.url,
				options.platform.env.SESSION_SECRET
			)
		}
	});
}
