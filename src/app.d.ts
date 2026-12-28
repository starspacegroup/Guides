// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
import type { D1Database, KVNamespace, Queue, R2Bucket } from '@cloudflare/workers-types';

declare global {
	namespace App {
		interface Locals {
			user?: {
				id: string;
				login: string;
				email: string;
				name?: string;
				avatarUrl?: string;
				isOwner: boolean;
				isAdmin?: boolean;
			};
			/** Set by the guide page so the view is counted against that guide. */
			viewedContentId?: string;
		}
		interface Platform {
			env: {
				DB: D1Database;
				KV: KVNamespace;
				MEDIA_BUCKET?: R2Bucket;
				QUEUE: Queue;
				TURNSTILE_SECRET_KEY: string;
				TURNSTILE_SITE_KEY?: string;
				GITHUB_CLIENT_ID?: string;
				GITHUB_CLIENT_SECRET?: string;
				GITHUB_OWNER_ID?: string;
				GITHUB_OWNER_USERNAME?: string;
				DISCORD_CLIENT_ID?: string;
				DISCORD_CLIENT_SECRET?: string;
				SESSION_SECRET?: string;
				SETUP_SECRET?: string;
				SECURITY_CONTACT?: string;
				REDIRECT_ALLOWED_HOSTS?: string;
				ENCRYPTION_KEY?: string;
				ENCRYPTION_KEY_PREVIOUS?: string;
			};
			context: {
				waitUntil(promise: Promise<unknown>): void;
			};
			cf?: { country?: string; verifiedBotCategory?: string; botManagement?: { score?: number } };
			caches: CacheStorage & { default: Cache };
		}
	}
}

export {};
