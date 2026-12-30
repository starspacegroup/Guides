import type { OAuthProvider } from '$lib/utils/oauth-state';

export type ConfiguredProviders = Record<OAuthProvider, boolean>;

async function isConfigured(
	platform: App.Platform | undefined,
	provider: OAuthProvider
): Promise<boolean> {
	const env = platform?.env;
	const fromEnv =
		provider === 'github'
			? env?.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
			: env?.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET;
	if (fromEnv) return true;
	try {
		const stored = await env?.KV?.get(`auth_config:${provider}`);
		const config = stored ? JSON.parse(stored) : null;
		return Boolean(config?.clientId && config?.clientSecret);
	} catch (err) {
		console.error(`Could not read the ${provider} sign-in settings:`, err);
		return false;
	}
}

/** Which sign-in providers a visitor can use, from the environment or from KV. */
export async function configuredProviders(
	platform: App.Platform | undefined
): Promise<ConfiguredProviders> {
	const [github, discord] = await Promise.all([
		isConfigured(platform, 'github'),
		isConfigured(platform, 'discord')
	]);
	return { github, discord };
}
