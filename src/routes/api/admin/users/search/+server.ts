import { requireAdmin } from '$lib/server/auth-guards';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const GITHUB_TIMEOUT_MS = 8000;

async function searchGitHub(fetch: typeof globalThis.fetch, query: string) {
	let response: Response;
	try {
		response = await fetch(
			`https://api.github.com/search/users?q=${encodeURIComponent(query)}&per_page=10`,
			{
				signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
				headers: {
					Accept: 'application/vnd.github.v3+json',
					'User-Agent': 'Guides'
				}
			}
		);
		if (response.ok) return await response.json();
	} catch (err) {
		console.error('Failed to search GitHub users:', err);
		if (err instanceof DOMException && err.name === 'TimeoutError') {
			throw error(504, 'GitHub did not answer in time. Try again.');
		}
		throw error(502, 'Could not reach GitHub. Try again.');
	}
	// GitHub refuses an exhausted search allowance with 403 or 429. Passed on as it is, a 403 would
	// read as "you may not do this".
	if (response.status === 403 || response.status === 429) {
		throw error(503, "GitHub's search limit is used up for now. Try again in a minute.");
	}
	throw error(502, `GitHub answered the search with error ${response.status}.`);
}

export const GET: RequestHandler = async ({ url, locals, fetch }) => {
	requireAdmin(locals);

	const query = url.searchParams.get('q');
	if (!query || query.length < 2) {
		return json({ users: [] });
	}

	const data = await searchGitHub(fetch, query);
	return json({
		users: (data.items || []).map((user: any) => ({
			login: user.login,
			id: user.id,
			avatar_url: user.avatar_url,
			html_url: user.html_url
		}))
	});
};
