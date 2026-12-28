/**
 * One host, so one sign-in, and one host in search results.
 *
 * The session cookie is host-only (no Domain attribute), so a visitor signed in
 * on `example.com` looks signed out on `www.example.com`. When a site is served
 * on both, `www` is sent to the canonical host before anything else runs.
 *
 * The canonical host comes from `SITE_ORIGIN`, never from a literal here. Requests
 * to anything that is not the canonical host (localhost, a `*.pages.dev`
 * deployment, a preview or tunnel host) are served as they are, but carry
 * `X-Robots-Tag: noindex, nofollow` so they never compete with production in a
 * search index.
 */
import { SITE_ORIGIN } from '$lib/utils/seo';

const NOINDEX = 'noindex, nofollow';

function hostnameOf(siteUrl: string): string {
	try {
		return new URL(siteUrl).hostname.toLowerCase();
	} catch {
		return '';
	}
}

/** Hosts where a `www` alias makes no sense: local, IP and platform-assigned. */
function hasNoWwwAlias(host: string): boolean {
	return (
		!host ||
		host === 'localhost' ||
		host.endsWith('.localhost') ||
		host.endsWith('.pages.dev') ||
		host.endsWith('.workers.dev') ||
		host.startsWith('www.') ||
		/^[\d.]+$/.test(host) ||
		host.includes(':')
	);
}

/** The canonical hostname, from the site config. */
export function canonicalHostname(siteUrl: string = SITE_ORIGIN): string {
	return hostnameOf(siteUrl);
}

/**
 * A redirect from `www.<canonical>` to the canonical host, or null when the
 * request is already there, is on some other host, or is exempt.
 * 301 for reads; 308 keeps the method and body of anything else.
 */
export function canonicalRedirect(
	url: URL,
	method: string,
	siteUrl: string = SITE_ORIGIN
): Response | null {
	const canonical = hostnameOf(siteUrl);
	if (hasNoWwwAlias(canonical)) return null;
	if (url.hostname.toLowerCase() !== `www.${canonical}`) return null;

	const target = new URL(url);
	target.hostname = canonical;
	target.protocol = 'https:';
	target.port = '';
	const status = method === 'GET' || method === 'HEAD' ? 301 : 308;
	return new Response(null, { status, headers: { location: target.href } });
}

/** Hosts that are never redirected to https: local development and bare addresses. */
function isLocalHost(hostname: string): boolean {
	const h = hostname.toLowerCase();
	return h === 'localhost' || h.endsWith('.localhost') || /^[\d.]+$/.test(h) || h.includes(':');
}

/**
 * A plain-HTTP request that reached the Worker (Cloudflare tells it in `cf-visitor`, or the proxy in
 * `x-forwarded-proto`) goes to the same address on HTTPS. Without this, a zone that has "Always use
 * HTTPS" off serves the site over HTTP. Local development has neither header and is skipped by
 * name as well, so it is never redirected. 301 for reads, 308 otherwise.
 */
export function httpsRedirect(url: URL, method: string, headers: Headers): Response | null {
	if (isLocalHost(url.hostname)) return null;
	let scheme = (headers.get('x-forwarded-proto') ?? '').split(',')[0].trim().toLowerCase();
	const visitor = headers.get('cf-visitor');
	if (visitor) {
		try {
			const found = (JSON.parse(visitor) as { scheme?: unknown } | null)?.scheme;
			if (typeof found === 'string') scheme = found.toLowerCase();
		} catch {
			// A header that is not JSON says nothing; keep what the proxy said.
		}
	}
	if (scheme !== 'http') return null;
	const target = new URL(url);
	target.protocol = 'https:';
	target.port = '';
	const status = method === 'GET' || method === 'HEAD' ? 301 : 308;
	return new Response(null, { status, headers: { location: target.href } });
}

/** True when this host should be kept out of search indexes. */
export function shouldNoindexHost(hostname: string, siteUrl: string = SITE_ORIGIN): boolean {
	const canonical = hostnameOf(siteUrl);
	return hostname.toLowerCase() !== canonical;
}

/** Set `X-Robots-Tag` on a response from a non-canonical host. */
export function withHostRobots(
	response: Response,
	hostname: string,
	siteUrl: string = SITE_ORIGIN
): Response {
	if (!shouldNoindexHost(hostname, siteUrl)) return response;
	try {
		response.headers.set('x-robots-tag', NOINDEX);
		return response;
	} catch {
		// Redirect and fetched responses have immutable headers: copy.
		const headers = new Headers(response.headers);
		headers.set('x-robots-tag', NOINDEX);
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers
		});
	}
}
