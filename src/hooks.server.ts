import { auditAround } from '$lib/server/audit';
import { canonicalRedirect, httpsRedirect, withHostRobots } from '$lib/server/canonical-host';
import { checkOrigin, crossSiteResponse, originInputFor } from '$lib/server/origin-guard';
import { withSecurityHeaders } from '$lib/server/security-headers';
import { resolveOwnerStatus } from '$lib/utils/auth-identity';
import { findValidSession } from '$lib/utils/db';
import { decodeDatabaseSessionCookie } from '$lib/utils/session';
import type { Handle } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';

export const authHandler: Handle = async ({ event, resolve }) => {
	const cookie = event.cookies.get('session');
	if (cookie) {
		try {
			const db = event.platform?.env.DB;
			if (!db) throw new Error('Session database unavailable');
			const token = await decodeDatabaseSessionCookie(cookie, event.platform?.env.SESSION_SECRET);
			if (!token) throw new Error('Invalid session cookie');
			const session = await findValidSession(db, token);
			if (!session) throw new Error('Expired or revoked session');
			const user = await db
				.prepare(
					`SELECT id, email, name, github_login, github_avatar_url, is_admin
				 FROM users WHERE id = ?`
				)
				.bind(session.user_id)
				.first<{
					id: string;
					email: string;
					name: string | null;
					github_login: string | null;
					github_avatar_url: string | null;
					is_admin: number;
				}>();
			if (!user) throw new Error('Session user missing');
			const isOwner = await resolveOwnerStatus(event.platform, user);
			event.locals.user = {
				id: user.id,
				login: user.github_login || user.email.split('@')[0] || user.email,
				email: user.email,
				name: user.name || undefined,
				avatarUrl: user.github_avatar_url || undefined,
				isOwner,
				isAdmin: user.is_admin === 1 || isOwner
			};
		} catch {
			delete event.locals.user;
			event.cookies.delete('session', { path: '/' });
		}
	}
	return resolve(event);
};

/** HSTS, nosniff, frame and referrer headers. Outermost, so redirects get them too. */
export const securityHeadersHandler: Handle = async ({ event, resolve }) =>
	withSecurityHeaders(await resolve(event));

/** Plain HTTP to https, www to the canonical host, and noindex on every other host. */
export const canonicalHostHandler: Handle = async ({ event, resolve }) => {
	const toHttps = httpsRedirect(event.url, event.request.method, event.request.headers);
	if (toHttps) return toHttps;
	const redirect = canonicalRedirect(event.url, event.request.method);
	if (redirect) return redirect;
	return withHostRobots(await resolve(event), event.url.hostname);
};

/** Refuses a cross-site write that rides on the session cookie. Runs before auth. */
export const originGuardHandler: Handle = async ({ event, resolve }) => {
	if (checkOrigin(originInputFor(event)) === 'deny') return crossSiteResponse();
	return resolve(event);
};

/** One row per successful admin change. Before auth: it reads `locals.user` after the response. */
export const auditHandler: Handle = ({ event, resolve }) => auditAround(event, resolve);

export const handle = sequence(
	securityHeadersHandler,
	canonicalHostHandler,
	originGuardHandler,
	auditHandler,
	authHandler
);
