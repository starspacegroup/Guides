import { auditAround } from '$lib/server/audit';
import { AccessCore } from '$lib/server/generated/access-core.js';
import { canonicalRedirect, httpsRedirect, withHostRobots } from '$lib/server/canonical-host';
import { checkOrigin, crossSiteResponse, originInputFor } from '$lib/server/origin-guard';
import {
	allowedRedirectHosts,
	getRedirectByFromPath,
	recordRedirectHit,
	redirectLocation
} from '$lib/server/redirects';
import {
	isConvertibleHtml,
	prefersMarkdown,
	toMarkdownResponse
} from '$lib/server/markdown-negotiation';
import { withSecurityHeaders } from '$lib/server/security-headers';
import { recordPageViewBuffered } from '$lib/utils/page-view-buffer';
import {
	browserBucket,
	deviceBucket,
	languageBucket,
	osBucket,
	referrerHostFrom,
	utcDay,
	utcHour
} from '$lib/utils/page-views';
import { BOT_UA, classifyTraffic } from '$lib/utils/traffic-class';
import { recordRequest } from '$lib/utils/usage';
import { resolveOwnerStatus } from '$lib/utils/auth-identity';
import { findValidSession } from '$lib/utils/db';
import { decodeDatabaseSessionCookie } from '$lib/utils/session';
import type { Handle } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';

/**
 * Who a session cookie belongs to, or null when it proves nothing: a bad signature, or no live
 * session row. Throws when that could not be found out (D1, KV or the signing secret is missing).
 */
async function userForCookie(
	platform: App.Platform | undefined,
	cookie: string
): Promise<App.Locals['user'] | null> {
	const db = platform?.env.DB;
	if (!db) throw new Error('Session database unavailable');
	const secret = platform.env.SESSION_SECRET;
	if (!secret && !import.meta.env.DEV) throw new Error('SESSION_SECRET is not configured');
	const token = await decodeDatabaseSessionCookie(cookie, secret);
	if (!token) return null;
	const session = await findValidSession(db, token);
	if (!session) return null;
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
	const isOwner = await resolveOwnerStatus(platform, user);
	return {
		id: user.id,
		login: user.github_login || user.email.split('@')[0] || user.email,
		email: user.email,
		name: user.name || undefined,
		avatarUrl: user.github_avatar_url || undefined,
		isOwner,
		isAdmin: AccessCore.__default.IsAdmin(isOwner, user.is_admin === 1)
	};
}

export const authHandler: Handle = async ({ event, resolve }) => {
	const cookie = event.cookies.get('session');
	if (cookie) {
		delete event.locals.user;
		try {
			const user = await userForCookie(event.platform, cookie);
			if (user) event.locals.user = user;
			else event.cookies.delete('session', { path: '/' });
		} catch (error) {
			// Signed out for this request only. The cookie may be good, so an outage must not take it.
			console.error('Could not check a session:', error);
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

const UNTRACKED_ROUTES = /^\/(admin|api|setup)(\/|$)/;

/**
 * Page-view stats: daily aggregate counters, admin-only
 * surface, no PII stored — the User-Agent is inspected for bots and audience
 * buckets, never kept.
 *
 * Deliberately narrow about what counts as a human page view: a matched route,
 * GET, 200, HTML, not an admin/api/setup route. Bots are not dropped: each view is classed
 * (src/lib/utils/traffic-class.ts) and only probably-real visitors get the detailed counters. Runs LAST in the
 * sequence so `locals.user` is populated and `signed_in` is accurate.
 *
 * Exported for direct unit testing (sequence() needs Kit's request store).
 */
export const pageViewsHandler: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);

	const routeId = event.route.id;
	const db = event.platform?.env?.DB;
	if (
		db &&
		routeId &&
		event.request.method === 'GET' &&
		response.status === 200 &&
		(response.headers.get('content-type') ?? '').includes('text/html') &&
		!UNTRACKED_ROUTES.test(routeId)
	) {
		// Audience buckets: headers are read transiently and mapped to a small
		// fixed vocabulary; the raw UA/hints are never stored.
		const headers = event.request.headers;
		const ua = headers.get('user-agent');
		const now = new Date();
		const cf = event.platform?.cf as
			| { verifiedBotCategory?: string; botManagement?: { score?: number } }
			| undefined;
		const view = {
			// Who it probably was. Bots and likely bots are counted by class only (see recordPageView).
			trafficClass: classifyTraffic({
				userAgent: ua,
				acceptLanguage: headers.get('accept-language'),
				secFetch: headers.get('sec-fetch-site') ?? headers.get('sec-fetch-mode'),
				verifiedBotCategory: cf?.verifiedBotCategory ?? null,
				botScore: cf?.botManagement?.score ?? null
			}),
			day: utcDay(now),
			hour: utcHour(now),
			pathKey: routeId,
			signedIn: Boolean(event.locals.user),
			contentId: event.locals.viewedContentId,
			referrerHost: referrerHostFrom(headers.get('referer'), event.url.hostname) ?? undefined,
			// Edge-provided country code only — no IP is read or stored.
			country: event.platform?.cf?.country,
			os: osBucket(headers.get('sec-ch-ua-platform'), ua),
			browser: browserBucket(headers.get('sec-ch-ua'), ua),
			device: deviceBucket(headers.get('sec-ch-ua-mobile'), ua),
			language: languageBucket(headers.get('accept-language'))
		};
		// Fire-and-forget: a visitor never waits on a counter write, and a stats
		// failure never breaks the page.
		// Buffered (src/lib/utils/page-view-buffer.ts): counters are summed in memory and
		// written as one upsert per counter per flush, so a busy day or a crawler burst does
		// not spend the free-plan write allowance. A quiet site still writes every view.
		const write = recordPageViewBuffered(db, view)?.catch(() => {});
		if (write) {
			if (event.platform?.context?.waitUntil) {
				event.platform.context.waitUntil(write);
			} else {
				await write;
			}
		}
	}

	return response;
};

/**
 * Platform usage: count EVERY Function invocation, which is what Cloudflare
 * bills — a strictly larger set than pageViewsHandler records (that one is
 * non-bot HTML GET 200s only). Bots, /api/* calls, redirects, 404s and non-GET
 * all cost requests against the plan, and on the free plan the site stops
 * serving once the daily allowance is gone.
 *
 * Counted in-process and flushed on a rate limit so the meter does not cost a
 * D1 write per request. FIRST in the sequence so nothing that returns early
 * goes uncounted.
 *
 * Exported for direct unit testing (sequence() needs Kit's request store).
 */
export const usageHandler: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);

	const db = event.platform?.env?.DB;
	if (db) {
		const write = recordRequest(db, {
			day: utcDay(new Date()),
			notFound: response.status === 404,
			bot: BOT_UA.test(event.request.headers.get('user-agent') ?? '')
		});
		// Only a due flush returns work; buffered requests cost nothing here.
		if (write) {
			const guarded = write.catch(() => {});
			if (event.platform?.context?.waitUntil) {
				event.platform.context.waitUntil(guarded);
			} else {
				await guarded;
			}
		}
	}

	return response;
};

/**
 * Admin-managed redirects (/admin/redirects). Consulted only
 * when the response is already a 404 for a GET/HEAD, so healthy pages pay
 * nothing. Checking the response rather than `route.id` matters: catch-all
 * routes like /[contentType] match any single segment and 404 from their load.
 *
 * Sits INSIDE usageHandler (a bounced request is counted once, as the redirect
 * it became) and OUTSIDE auth and pageViewsHandler (a redirect is never a page
 * view, and the stale 404 render is simply discarded). A missing table or a D1
 * error falls through to the plain 404.
 *
 * Exported for direct unit testing (sequence() needs Kit's request store).
 */
export const redirectsHandler: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	const method = event.request.method;
	const db = event.platform?.env?.DB;
	if (response.status !== 404 || !db || (method !== 'GET' && method !== 'HEAD')) return response;

	try {
		const redirect = await getRedirectByFromPath(db, event.url.pathname);
		if (!redirect) return response;
		const location = redirectLocation(
			redirect,
			event.url,
			allowedRedirectHosts(event.platform?.env?.REDIRECT_ALLOWED_HOSTS)
		);
		if (!location) return response;
		const hit = recordRedirectHit(db, redirect.id).catch(() => {});
		if (event.platform?.context?.waitUntil) {
			event.platform.context.waitUntil(hit);
		} else {
			await hit;
		}
		return new Response(null, { status: redirect.status, headers: { location } });
	} catch {
		return response;
	}
};

/**
 * Serve Markdown to agents that ask for it with `Accept: text/markdown`. Runs outside the stats
 * hook so an agent's read still counts as the HTML view it was.
 */
export const markdownHandler: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	if (!isConvertibleHtml(response)) return response;
	response.headers.set('Vary', 'Accept');
	if (!prefersMarkdown(event.request.headers.get('accept'))) return response;
	try {
		return await toMarkdownResponse(response);
	} catch (error) {
		// A conversion failure must never cost the caller the page.
		console.error('markdown negotiation: conversion failed', error);
		return response;
	}
};

export const handle = sequence(
	securityHeadersHandler,
	usageHandler,
	canonicalHostHandler,
	originGuardHandler,
	redirectsHandler,
	markdownHandler,
	auditHandler,
	authHandler,
	pageViewsHandler
);
