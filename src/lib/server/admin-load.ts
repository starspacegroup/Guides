import { error } from '@sveltejs/kit';

/**
 * Read one of the site's own admin APIs for a page load. A failure becomes an error that carries the
 * API's own words, never an empty list: "no users" and "could not load the users" need different
 * action from the person reading.
 */
export async function loadAdminJson<T = any>(
	fetch: typeof globalThis.fetch,
	url: string,
	what: string
): Promise<T> {
	let response: Response;
	try {
		response = await fetch(url);
	} catch (err) {
		console.error(`Failed to load ${what}:`, err);
		throw error(502, `Could not load ${what}: the request did not get through. Try again.`);
	}
	if (!response.ok) {
		const body = (await response.json().catch(() => null)) as { message?: string } | null;
		throw error(
			response.status,
			`Could not load ${what}: ${body?.message ?? `error ${response.status}`}`
		);
	}
	return (await response.json()) as T;
}

/** The tags of a section, for a page that is still useful without them. */
export async function loadTags(
	fetch: typeof globalThis.fetch,
	contentType: { slug: string; settings?: { hasTags?: boolean } }
): Promise<{ tags: any[]; tagsFailed: boolean }> {
	if (!contentType.settings?.hasTags) return { tags: [], tagsFailed: false };
	try {
		const data = await loadAdminJson(fetch, `/api/cms/${contentType.slug}/tags`, 'the tags');
		return { tags: data.tags || [], tagsFailed: false };
	} catch {
		return { tags: [], tagsFailed: true };
	}
}
