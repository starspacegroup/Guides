/**
 * What the model is sent: a server-written system message with the current time
 * (ai-agents/a-model-has-no-clock), then the newest user and assistant turns.
 */
import type { ChatMessage } from './openai-chat';

export const MAX_CONTEXT_MESSAGES = 40;
export const MAX_CONTEXT_CHARS = 48_000;

/** A request the server refuses; the message is safe to show. */
export class ChatInputError extends Error {}

export function isStorableTimeZone(timeZone: unknown): timeZone is string {
	if (typeof timeZone !== 'string') return false;
	if (timeZone === 'UTC') return true;
	// Region/City only: "EST" and offsets never observe daylight saving.
	if (!/^[A-Za-z][A-Za-z0-9_+-]*\/[A-Za-z0-9_+\-/]+$/.test(timeZone)) return false;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone });
		return true;
	} catch {
		return false;
	}
}

function timeContext(now: Date, timeZone: unknown): string {
	if (!isStorableTimeZone(timeZone)) {
		return `Current time: ${now.toISOString()}. User time zone: unknown. Ask before assuming one.`;
	}
	const local = new Intl.DateTimeFormat('en-US', {
		timeZone,
		dateStyle: 'full',
		timeStyle: 'long'
	}).format(now);
	return `Current time: ${now.toISOString()} (${local}). User time zone: ${timeZone}.`;
}

export function buildChatContext(
	messages: unknown[],
	timeZone: unknown,
	now: Date = new Date()
): ChatMessage[] {
	const turns = messages.map((raw) => {
		const { role, content } = (raw ?? {}) as { role?: unknown; content?: unknown };
		if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') {
			throw new ChatInputError('Invalid messages format');
		}
		return { role, content } as ChatMessage;
	});

	let chars = 0;
	let start = turns.length;
	while (start > 0 && turns.length - start < MAX_CONTEXT_MESSAGES) {
		chars += turns[start - 1].content.length;
		if (chars > MAX_CONTEXT_CHARS) break;
		start--;
	}
	if (start === turns.length) throw new ChatInputError('Message is too long');

	const dropped = start
		? ` ${start} older messages of this conversation were left out to fit; say so if asked about them.`
		: '';
	return [{ role: 'system', content: timeContext(now, timeZone) + dropped }, ...turns.slice(start)];
}
