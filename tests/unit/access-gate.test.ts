import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { requireAdmin, requireOwner, requireUser } from '$lib/server/auth-guards';
import { AccessCore } from '$lib/server/generated/access-core.js';
import { isPiiRevealed } from '$lib/server/pii-mask';
import { resolveOwnerStatus } from '$lib/utils/auth-identity';

const core = AccessCore.__default;

const status = (run: () => unknown): number => {
	try {
		run();
		return 0;
	} catch (thrown) {
		return (thrown as { status: number }).status;
	}
};

describe('the gate matches its proved core', () => {
	it('for every combination of role flags', () => {
		for (const isOwner of [true, false]) {
			for (const isAdmin of [true, false, undefined]) {
				const locals = { user: { id: 'u', login: 'u', email: 'u@x.test', isOwner, isAdmin } };
				expect(status(() => requireUser(locals))).toBe(0);
				expect(status(() => requireAdmin(locals))).toBe(
					core.AdminGate(true, isOwner, isAdmin === true)
				);
				expect(status(() => requireOwner(locals))).toBe(core.OwnerGate(true, isOwner));
			}
		}
		for (const gate of [requireUser, requireAdmin, requireOwner]) {
			expect(status(() => gate({}))).toBe(401);
		}
	});

	it('nothing but the boolean true opens a gate', () => {
		fc.assert(
			fc.property(fc.anything(), fc.anything(), (isOwner, isAdmin) => {
				fc.pre(isOwner !== true && isAdmin !== true);
				const locals = { user: { id: 'u', isOwner, isAdmin } } as unknown as App.Locals;
				expect(status(() => requireAdmin(locals))).toBe(403);
				expect(status(() => requireOwner(locals))).toBe(403);
			})
		);
	});

	it('personal data needs the owner and the switch', () => {
		fc.assert(
			fc.property(fc.boolean(), fc.option(fc.string(), { nil: undefined }), (isOwner, cookie) => {
				expect(isPiiRevealed({ isOwner, isAdmin: true }, cookie)).toBe(isOwner && cookie === '1');
			})
		);
		expect(isPiiRevealed({ isOwner: true }, '1')).toBe(true);
		expect(isPiiRevealed(undefined, '1')).toBe(false);
	});
});

const link = (providerId: string | null) => ({
	prepare: () => ({
		bind: () => ({
			first: async () => (providerId === null ? null : { provider_account_id: providerId })
		})
	})
});
const owner = (env: Record<string, unknown>, id: string, github_login: string | null = null) =>
	resolveOwnerStatus({ env } as unknown as App.Platform, { id, github_login });
const kv = (values: Record<string, string>) => ({
	get: async (key: string) => values[key] ?? null
});

describe('ownership is a numeric id, never a name', () => {
	// The shape production has after /setup: both values in KV, none in the environment.
	const production = { KV: kv({ github_owner_id: '583231', github_owner_username: 'octocat' }) };

	it('the configured owner still gets in, from KV and from the environment', async () => {
		expect(await owner(production, '583231', 'octocat')).toBe(true);
		expect(await owner({ ...production, DB: link('583231') }, 'invited-uuid')).toBe(true);
		expect(await owner({ GITHUB_OWNER_ID: '583231' }, '583231')).toBe(true);
		expect(await owner({ GITHUB_OWNER_ID: '583231', DB: link('583231') }, 'discord_1')).toBe(true);
	});

	it('the owner name alone gives nothing', async () => {
		expect(await owner({ ...production, DB: link('1') }, '1', 'octocat')).toBe(false);
		expect(await owner({ GITHUB_OWNER_USERNAME: 'octocat' }, '1', 'octocat')).toBe(false);
		expect(await owner({ KV: kv({ github_owner_username: 'octocat' }) }, '1', 'octocat')).toBe(
			false
		);
		expect(await owner({ GITHUB_OWNER_ID: 'octocat' }, 'octocat', 'octocat')).toBe(false);
	});

	it('a stored value that is not a number is not an owner id', async () => {
		const env = { KV: kv({ github_owner_id: 'octocat' }), DB: link('octocat') };
		expect(await owner(env, 'octocat', 'octocat')).toBe(false);
	});

	it('for any login and any other id, only the owner id decides', async () => {
		const id = fc.integer({ min: 1 }).map(String);
		await fc.assert(
			fc.asyncProperty(id, id, id, fc.string(), async (ownerId, userId, linked, login) => {
				const env = {
					GITHUB_OWNER_ID: ownerId,
					GITHUB_OWNER_USERNAME: login,
					DB: link(linked)
				};
				expect(await owner(env, userId, login)).toBe(userId === ownerId || linked === ownerId);
			})
		);
	});
});
