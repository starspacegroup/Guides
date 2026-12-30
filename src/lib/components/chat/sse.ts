/** Reads the chat stream of /api/chat/stream. A reply counts only when it ends with [DONE]. */

export interface ChatUsage {
	inputTokens: number;
	outputTokens: number;
	totalCost: number;
	model: string;
	displayName: string;
}

export class ChatStreamError extends Error {}

export async function readChatStream(
	body: ReadableStream<Uint8Array>,
	onContent: (content: string) => void = () => {}
): Promise<{ content: string; usage?: ChatUsage }> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	let content = '';
	let usage: ChatUsage | undefined;
	let complete = false;

	function take(line: string) {
		if (!line.startsWith('data: ')) return;
		const data = line.slice(6).trim();
		if (data === '[DONE]') {
			complete = true;
			return;
		}
		let parsed;
		try {
			parsed = JSON.parse(data);
		} catch (error) {
			console.error('Failed to parse SSE:', error);
			return;
		}
		if (parsed.error) throw new ChatStreamError(String(parsed.error));
		if (parsed.content) {
			content += parsed.content;
			onContent(content);
		}
		if (parsed.usage) usage = parsed.usage;
	}

	while (true) {
		const { done, value } = await reader.read();
		// A line, and even one character, can be split across two chunks.
		buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
		const lines = buffer.split('\n');
		buffer = done ? '' : lines.pop()!;
		lines.forEach(take);
		if (done) break;
	}

	if (!complete) throw new ChatStreamError('The reply was cut off before it finished.');
	return { content, usage };
}
