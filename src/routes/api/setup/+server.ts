import { requireOwner } from '$lib/server/auth-guards';
import { authConfigSpec, rethrowSecretError, sealRecordSecret } from '$lib/server/secret-store';
import { timingSafeEqualStrings } from '$lib/server/timing-safe';
import { clientAddress, hitLimits, SETUP_LIMITS, tooManyRequests } from '$lib/server/request-limit';
import { readSetupState } from '$lib/server/setup-state';
import { error, isHttpError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const GITHUB_TIMEOUT_MS = 8000;

/**
 * Write the setup keys in order. KV has no transaction, so on a failure the ones already written go
 * back to what they were: setup is either finished or as if it never ran.
 */
async function writeAll(kv: App.Platform['env']['KV'], entries: [string, string][]) {
	const before = new Map<string, string | null>();
	for (const [key] of entries) before.set(key, await kv.get(key));
	const written: string[] = [];
	try {
		for (const [key, value] of entries) {
			await kv.put(key, value);
			written.push(key);
		}
	} catch (cause) {
		console.error('Setup could not write to KV:', cause);
		const undone = await Promise.allSettled(
			written.map((key) => {
				const old = before.get(key);
				return old ? kv.put(key, old) : kv.delete(key);
			})
		);
		const left = written.filter((_key, index) => undone[index].status === 'rejected');
		throw error(
			500,
			left.length
				? `Setup failed, and these keys could not be put back: ${left.join(', ')}. Run setup again.`
				: 'Setup failed and nothing was saved. Try again.'
		);
	}
}

export const GET: RequestHandler = async ({ platform }) => {
	try {
		const kv = platform?.env.KV;
		if (!kv) throw error(500, 'KV storage not available');
		const [config, owner, locked] = await Promise.all([
			kv.get('auth_config:github'),
			kv.get('github_owner_id'),
			kv.get('admin_first_login_completed')
		]);
		return json({ hasConfig: !!config, hasAdmin: !!owner, setupLocked: !!locked });
	} catch (err) {
		if (isHttpError(err)) throw err;
		throw error(500, 'Failed to check setup status');
	}
};

export const POST: RequestHandler = async ({ request, platform, locals }) => {
	try {
		const kv = platform?.env.KV;
		if (!kv) throw error(500, 'KV storage not available');
		// Lock on a finished installation only. A partial write leaves nobody able to log in, so
		// locking on any single key would strand it: no owner exists to satisfy requireOwner, and
		// the setup secret would be refused. Incomplete state stays repairable by the secret holder.
		const { complete } = await readSetupState(kv);
		if (complete) {
			requireOwner(locals);
			throw error(403, 'Setup is locked. Use the owner-only reset endpoint first.');
		}
		if (platform.env.DB) {
			const limit = await hitLimits(platform.env.DB, SETUP_LIMITS, clientAddress(request));
			if (!limit.allowed) return tooManyRequests(limit.retryAfter);
		}
		const setupSecret = platform.env.SETUP_SECRET;
		if (!setupSecret) throw error(503, 'SETUP_SECRET is not configured');
		if (
			!timingSafeEqualStrings(request.headers.get('authorization') ?? '', `Bearer ${setupSecret}`)
		)
			throw error(401, 'Invalid setup credentials');
		const data = await request.json();
		if (!data.clientId || !data.clientSecret)
			throw error(400, 'Client ID and Client Secret are required');
		if (data.provider && data.provider !== 'github')
			throw error(400, 'Initial setup only supports GitHub');
		const username = data.adminGithubUsername?.trim();
		if (!username) throw error(400, 'Admin GitHub Username is required');
		if (!/^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(username))
			throw error(400, 'Invalid GitHub username format');
		const response = await fetch(`https://api.github.com/users/${username}`, {
			signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
			headers: {
				Accept: 'application/vnd.github.v3+json',
				'User-Agent': 'Guides'
			}
		}).catch((err) => {
			console.error('Setup could not reach GitHub:', err);
			throw error(502, 'Could not reach GitHub to look up that user. Try again.');
		});
		if (!response.ok)
			throw error(
				response.status === 404 ? 404 : 502,
				response.status === 404
					? `GitHub user '${username}' not found`
					: 'Failed to fetch GitHub user information'
			);
		const githubUser = await response.json();
		const now = new Date().toISOString();
		// Sealed before anything is written, so a bad ENCRYPTION_KEY leaves nothing half done.
		const config = await sealRecordSecret(
			platform,
			{
				id: crypto.randomUUID(),
				provider: 'github',
				clientId: data.clientId,
				createdAt: now,
				updatedAt: now
			},
			authConfigSpec('github'),
			String(data.clientSecret)
		);
		// Owner first, OAuth config last: if even the clean-up fails, what is left cannot
		// authenticate anyone, rather than authenticating everyone as nobody.
		await writeAll(kv, [
			['github_owner_id', String(githubUser.id)],
			['github_owner_username', String(githubUser.login)],
			['auth_config:github', JSON.stringify(config)]
		]);
		return json({
			success: true,
			message: `Configuration saved! Admin user set to @${githubUser.login}.`,
			adminUsername: String(githubUser.login),
			adminId: String(githubUser.id)
		});
	} catch (err) {
		if (isHttpError(err)) throw err;
		rethrowSecretError(err);
		throw error(500, 'Failed to save configuration');
	}
};
