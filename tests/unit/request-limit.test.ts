import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
	CHAT_LIMITS,
	clientAddress,
	hitLimits,
	tooManyRequests,
	windowStart,
	withinLimit
} from '../../src/lib/server/request-limit';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

describe('request limits', () => {
	it('a window starts at or before now and lasts exactly its length', () => {
		fc.assert(
			fc.property(fc.nat(2_000_000_000), fc.integer({ min: 1, max: 86_400 }), (now, length) => {
				const start = windowStart(now * 1000, length);
				expect(start % length).toBe(0);
				expect(now - start).toBeGreaterThanOrEqual(0);
				expect(now - start).toBeLessThan(length);
			})
		);
		expect(withinLimit(5, 5)).toBe(true);
		expect(withinLimit(6, 5)).toBe(false);
	});

	it('reads only the address Cloudflare sets', () => {
		const request = (headers: Record<string, string>) =>
			new Request('https://x.test', { headers });
		expect(clientAddress(request({ 'cf-connecting-ip': '1.2.3.4' }))).toBe('1.2.3.4');
		expect(clientAddress(request({ 'x-forwarded-for': '9.9.9.9' }))).toBe('unknown');
	});

	it('answers 429 with Retry-After', () => {
		const response = tooManyRequests(42);
		expect(response.status).toBe(429);
		expect(response.headers.get('retry-after')).toBe('42');
	});

	it('allows the request when the counter cannot be reached', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const db = {
			prepare: () => {
				throw new Error('no table');
			}
		} as any;
		expect(await hitLimits(db, CHAT_LIMITS, 'u')).toEqual({ allowed: true, retryAfter: 0 });
	});

	it.skipIf(!sqliteAvailable)('refuses the hit after the last allowed one, per caller', async () => {
		const db = createSqliteD1();
		const limits = [{ scope: 't', max: 3, windowSeconds: 600 }];
		const now = 1_000_000_000_000;
		for (let i = 0; i < 3; i++) {
			expect((await hitLimits(db, limits, 'a', now)).allowed).toBe(true);
		}
		const refused = await hitLimits(db, limits, 'a', now);
		expect(refused.allowed).toBe(false);
		expect(refused.retryAfter).toBeGreaterThan(0);
		expect((await hitLimits(db, limits, 'b', now)).allowed).toBe(true);
		expect((await hitLimits(db, limits, 'a', now + 600_000)).allowed).toBe(true);
	});
});
