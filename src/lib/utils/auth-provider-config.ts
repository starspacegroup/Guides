import { authConfigSpec, readRecordWithSecret, redactRecord } from '$lib/server/secret-store';
import type { OAuthProvider } from './oauth-state';

export const AUTH_PROVIDERS = ['github', 'discord'] as const satisfies readonly OAuthProvider[];

export interface AuthProviderConfig {
	id: string;
	provider: OAuthProvider;
	clientId: string;
	clientSecret: string;
	/** Last four characters of the secret, for display. Absent on old records. */
	clientSecretLast4?: string;
	createdAt: string;
	updatedAt: string;
	updatedBy?: string;
}

export interface AuthProviderSummary {
	id: string;
	clientId: string;
	createdAt: string;
	clientSecretConfigured: boolean;
	clientSecretLast4: string | null;
}

export function isAuthProvider(value: unknown): value is OAuthProvider {
	return value === 'github' || value === 'discord';
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function parseConfigRecord(value: string): Record<string, unknown> {
	const config: unknown = JSON.parse(value);
	if (!isRecord(config)) throw new TypeError('Invalid authentication provider configuration');
	return config;
}

export function parseAuthProviderConfig(value: string): AuthProviderConfig | null {
	const config = parseConfigRecord(value);
	if (
		typeof config.id !== 'string' ||
		!isAuthProvider(config.provider) ||
		typeof config.clientId !== 'string' ||
		typeof config.clientSecret !== 'string' ||
		typeof config.createdAt !== 'string' ||
		typeof config.updatedAt !== 'string'
	) {
		return null;
	}
	return {
		id: config.id,
		provider: config.provider,
		clientId: config.clientId,
		clientSecret: config.clientSecret,
		createdAt: config.createdAt,
		updatedAt: config.updatedAt,
		...(typeof config.clientSecretLast4 === 'string'
			? { clientSecretLast4: config.clientSecretLast4 }
			: {}),
		...(typeof config.updatedBy === 'string' ? { updatedBy: config.updatedBy } : {})
	};
}

export async function readAuthProviderSummary(
	kv: App.Platform['env']['KV'],
	provider: OAuthProvider
): Promise<AuthProviderSummary | null> {
	const stored = await kv.get(`auth_config:${provider}`);
	if (!stored) return null;
	const config = parseConfigRecord(stored);
	if (typeof config.id !== 'string' || typeof config.clientId !== 'string') return null;
	const secret = redactRecord(config, authConfigSpec(provider));
	return {
		id: config.id,
		clientId: config.clientId,
		createdAt: typeof config.createdAt === 'string' ? config.createdAt : '',
		clientSecretConfigured: secret.clientSecretConfigured === true,
		clientSecretLast4: secret.clientSecretLast4 as string | null
	};
}

export async function readAuthProviderConfig(
	kv: App.Platform['env']['KV'],
	provider: OAuthProvider
): Promise<AuthProviderConfig | null> {
	const stored = await kv.get(`auth_config:${provider}`);
	return stored ? parseAuthProviderConfig(stored) : null;
}

export async function getAuthProviderCredentials(
	platform: App.Platform | undefined,
	provider: OAuthProvider
) {
	const credentials =
		provider === 'github'
			? {
					clientId: platform?.env.GITHUB_CLIENT_ID,
					clientSecret: platform?.env.GITHUB_CLIENT_SECRET
				}
			: {
					clientId: platform?.env.DISCORD_CLIENT_ID,
					clientSecret: platform?.env.DISCORD_CLIENT_SECRET
				};
	if ((!credentials.clientId || !credentials.clientSecret) && platform?.env.KV) {
		const stored = await readRecordWithSecret<Record<string, unknown>>(
			platform,
			`auth_config:${provider}`,
			authConfigSpec(provider)
		);
		const { clientId, clientSecret } = stored?.record ?? {};
		credentials.clientId ||= typeof clientId === 'string' ? clientId : undefined;
		credentials.clientSecret ||= typeof clientSecret === 'string' ? clientSecret : undefined;
	}
	return credentials;
}
