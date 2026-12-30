import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RequestLimitCore } from '$lib/server/generated/request-limit-core.js';
import { hitLimits, windowStart, withinLimit } from '$lib/server/request-limit';
import { createSqliteD1, sqliteAvailable } from '../helpers/sqlite-d1';

const core = RequestLimitCore.__default;
const seconds = fc.integer({ min: 0, max: 4_102_444_800 });
const windowSeconds = fc.integer({ min: 1, max: 86_400 * 31 });

describe('the limiter matches its proved core', () => {
	it('window arithmetic', () => {
		fc.assert(
			fc.property(seconds, windowSeconds, fc.integer({ min: 0, max: 999 }), (now, window, ms) => {
				const start = windowStart(now * 1000 + ms, window);
				expect(start).toBe(core.WindowStart(now, window));
				expect(start % window).toBe(0);
				expect(start <= now && now < start + window).toBe(true);
			})
		);
	});

	it('a refused caller comes back exactly when the next window opens', () => {
		fc.assert(
			fc.property(seconds, windowSeconds, fc.nat(500), fc.nat(500), (now, window, hits, max) => {
				const wait = core.RetryAfter(hits, max, now, window);
				expect(wait === 0).toBe(withinLimit(hits, max));
				if (wait) expect(core.WindowStart(now + wait, window)).toBe(now + wait);
			})
		);
	});

	it.skipIf(!sqliteAvailable)('a window lets through exactly the first max requests', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 1, max: 6 }),
				fc.array(fc.integer({ min: 0, max: 59 }), { minLength: 1, maxLength: 20 }),
				async (max, offsets) => {
					const db = createSqliteD1(['0017_request_limits.sql']);
					const limits = [{ scope: 's', max, windowSeconds: 60 }];
					let allowed = 0;
					for (const offset of offsets) {
						const result = await hitLimits(db, limits, 'caller', (6000 + offset) * 1000);
						if (result.allowed) allowed += 1;
						else expect(result.retryAfter).toBe(60 - offset);
						expect(
							(
								await hitLimits(
									db,
									limits,
									`other-${allowed}-${offset}-${Math.random()}`,
									6_000_000
								)
							).allowed
						).toBe(true);
					}
					expect(allowed).toBe(Math.min(max, offsets.length));
				}
			),
			{ numRuns: 25 }
		);
	});
});
