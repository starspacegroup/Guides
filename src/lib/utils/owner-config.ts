interface OwnerConfigEnv {
	GITHUB_OWNER_ID?: string;
	KV?: {
		get(key: string): Promise<string | null>;
	};
}

/** GitHub account ids are plain numbers. Anything else, such as a user name, is not an owner id. */
function numericId(value: string | null | undefined): string | undefined {
	const id = value?.trim() ?? '';
	return /^\d+$/.test(id) ? id : undefined;
}

/** The owner's numeric GitHub id: from the environment, else the one `/setup` stored in KV. */
export async function resolveGitHubOwnerId(env?: OwnerConfigEnv): Promise<string | undefined> {
	return numericId(env?.GITHUB_OWNER_ID) ?? numericId(await env?.KV?.get('github_owner_id'));
}
