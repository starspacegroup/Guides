/**
 * Chat failures and the words for them (reliability/say-what-actually-failed).
 * Separate from openai-chat.ts so routes can classify while that module is mocked.
 */

/** KV could not be read, or a stored key could not be opened. Not "no key configured". */
export class KeyStoreError extends Error {
	constructor() {
		super('Could not read the AI key settings');
		this.name = 'KeyStoreError';
	}
}

export class OpenAIError extends Error {
	constructor(
		message: string,
		/** HTTP status from OpenAI; 0 when no answer arrived. Not called `status`: routes rethrow those. */
		readonly upstreamStatus: number,
		readonly upstreamMessage: string
	) {
		super(message);
		this.name = 'OpenAIError';
	}
}

/** Keys and account ids never reach the browser, whatever upstream echoes back. */
function scrub(text: string): string {
	return text.replace(/\b(sk|org|proj|req)[-_][^\s.,;:'"]+/g, '$1-…').slice(0, 300);
}

/** A sentence safe to show a signed-in user: the kind of failure, then upstream's words. */
export function describeOpenAIFailure(err: unknown): string {
	if (err instanceof KeyStoreError) return `${err.message}. Try again.`;
	if ((err as { name?: string })?.name === 'TimeoutError') {
		return 'OpenAI did not respond in time. Try again.';
	}
	if (!(err instanceof OpenAIError)) return 'The chat request failed for an unexpected reason.';

	const status = err.upstreamStatus;
	const kind =
		status === 0
			? 'Could not reach OpenAI'
			: status === 401 || status === 403
				? "OpenAI refused the site's API key"
				: status === 429
					? 'OpenAI rate limit or quota reached'
					: status >= 500
						? 'OpenAI had a server error'
						: 'OpenAI rejected the request';
	const words = scrub(err.upstreamMessage);
	return words ? `${kind}: ${words}` : `${kind}.`;
}
