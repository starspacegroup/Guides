import type { D1Database } from '@cloudflare/workers-types';
import { RequestLimitCore } from './generated/request-limit-core.js';

const core = RequestLimitCore.__default;

/**
 * A limit on how often one caller may do something costly (from NebulaKit).
 *
 * Fixed windows, counted in D1 (KV allows only 1,000 writes a day on the free plan). One statement
 * per check adds the hit and returns the new count, so two requests at the same moment cannot both
 * read "one left". The caller (address or user id) is stored only as a SHA-256.
 *
 * The window and the limit are decided in dafny/RequestLimit.dfy (proved: a window lets through exactly
 * the first `max` requests, and `retryAfter` lands on the start of the next one). This file moves
 * values between D1 and those functions.
 *
 * This is a guard on cost, not an authorisation boundary: if the table cannot be reached the request
 * is allowed.
 */
export interface RequestLimit {
	/** Names what is being limited; part of the row's key. */
	scope: string;
	/** Most hits allowed in one window. */
	max: number;
	windowSeconds: number;
}

/** Starting a sign-in writes a D1 row without any authentication. */
export const OAUTH_START_LIMITS: RequestLimit[] = [
	{ scope: 'oauth-start:10m', max: 20, windowSeconds: 600 }
];

/** Guessing SETUP_SECRET. */
export const SETUP_LIMITS: RequestLimit[] = [{ scope: 'setup:10m', max: 10, windowSeconds: 600 }];

/** Chat spends the owner's OpenAI credit, and any signed-in account can use it. */
export const CHAT_LIMITS: RequestLimit[] = [
	{ scope: 'chat:10m', max: 30, windowSeconds: 600 },
	{ scope: 'chat:day', max: 200, windowSeconds: 86_400 }
];

/** A voice session costs far more than a text message. */
export const VOICE_LIMITS: RequestLimit[] = [
	{ scope: 'voice:10m', max: 5, windowSeconds: 600 },
	{ scope: 'voice:day', max: 20, windowSeconds: 86_400 }
];

/** The address Cloudflare saw. Never a client-settable forwarding header. */
export function clientAddress(request: Request | undefined): string {
	return request?.headers?.get('cf-connecting-ip') || 'unknown';
}

/** The start (unix seconds) of the fixed window that `nowMs` falls in. */
export function windowStart(nowMs: number, windowSeconds: number): number {
	return core.WindowStart(Math.floor(nowMs / 1000), windowSeconds);
}

/** Whether a window that has now been hit `hits` times is still within its limit. */
export function withinLimit(hits: number, max: number): boolean {
	return core.WithinLimit(hits, max);
}

async function sha256(text: string): Promise<string> {
	const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface LimitResult {
	allowed: boolean;
	/** Seconds until the window that refused it ends (0 when allowed). */
	retryAfter: number;
}

/**
 * Count one hit against every limit given, and say whether all of them still allow it. Every limit is
 * counted even when an earlier one refuses, so a refused client cannot keep the longer window empty.
 */
export async function hitLimits(
	db: D1Database,
	limits: readonly RequestLimit[],
	address: string,
	nowMs = Date.now()
): Promise<LimitResult> {
	try {
		const who = await sha256(address);
		const now = Math.floor(nowMs / 1000);
		let retryAfter = 0;
		for (const limit of limits) {
			const start = windowStart(nowMs, limit.windowSeconds);
			const row = await db
				.prepare(
					`INSERT INTO request_limits (scope, who, window_start, hits) VALUES (?, ?, ?, 1)
					 ON CONFLICT (scope, who, window_start) DO UPDATE SET hits = hits + 1
					 RETURNING hits`
				)
				.bind(limit.scope, who, start)
				.first<{ hits: number }>();
			// Old windows are only clutter: clear a batch when a new window opens.
			const hits = Number(row?.hits ?? 1);
			if (Number(row?.hits) === 1) await pruneLimits(db, nowMs);
			retryAfter = Math.max(retryAfter, core.RetryAfter(hits, limit.max, now, limit.windowSeconds));
		}
		return { allowed: retryAfter === 0, retryAfter };
	} catch (err) {
		console.error('request limit unavailable, allowing the request:', err);
		return { allowed: true, retryAfter: 0 };
	}
}

/** Most old rows removed in one go: never an unbounded DELETE. */
const PRUNE_BATCH = 200;

/** Delete windows that ended more than two days ago. Safe to call often; never throws. */
export async function pruneLimits(db: D1Database, nowMs = Date.now()): Promise<void> {
	try {
		await db
			.prepare(
				`DELETE FROM request_limits WHERE (scope, who, window_start) IN (
					 SELECT scope, who, window_start FROM request_limits WHERE window_start < ? LIMIT ?
				 )`
			)
			.bind(Math.floor(nowMs / 1000) - 2 * 86_400, PRUNE_BATCH)
			.run();
	} catch {
		// old rows are only clutter
	}
}

/** A 429 that says when to come back. */
export function tooManyRequests(retryAfter: number): Response {
	return new Response(JSON.stringify({ message: 'Too many requests. Try again later.' }), {
		status: 429,
		headers: {
			'content-type': 'application/json',
			'cache-control': 'no-store',
			'retry-after': String(retryAfter)
		}
	});
}
