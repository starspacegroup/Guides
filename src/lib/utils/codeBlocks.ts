import { LANGUAGES, resolveLanguage, type CodeLanguageDefinition } from './codeLanguages';

export { CODE_LANGUAGE_GROUPS } from './codeLanguages';

function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

function getLanguageLabel(language?: string | null): string {
	const id = resolveLanguage(language);
	if (id) return id === 'plaintext' ? 'Code' : LANGUAGES[id].label;
	const name = language?.trim() ?? '';
	return name ? name.toUpperCase() : 'Code';
}

const span = (type: string, text: string): string =>
	`<span class="token ${type}">${escapeHtml(text)}</span>`;

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Lexer {
	pattern: RegExp;
	keywords: Set<string>;
	literals: Set<string>;
}

function stringPattern(delimiter: string, definition: CodeLanguageDefinition): string {
	if (delimiter === 'char') return "'(?:\\\\[^'\\n]+|[^'\\\\\\n])'";
	if (delimiter.length === 3) return `${delimiter}[\\s\\S]*?${delimiter}`;
	const newline = delimiter === '`' || definition.multilineStrings ? '' : '\\n';
	const apostrophe = definition.apostrophes ? '(?<![\\p{L}\\p{N}])' : '';
	return `${apostrophe}${delimiter}(?:\\\\[\\s\\S]|[^${delimiter}\\\\${newline}])*${delimiter}`;
}

const lexers = new Map<CodeLanguageDefinition, Lexer>();

/** One regex per language, read left to right, so a comment inside a string stays a string. */
function getLexer(definition: CodeLanguageDefinition): Lexer {
	const cached = lexers.get(definition);
	if (cached) return cached;

	const comments = [
		...(definition.blockComments ?? []).map(
			([open, close]) => `${escapeRegex(open)}[\\s\\S]*?(?:${escapeRegex(close)}|$(?![\\s\\S]))`
		),
		...(definition.lineComments ?? []).map((start) => {
			// `$#` in a shell and `https://` in a page are not comments.
			const guard =
				start === '#' && definition.spacedHash ? '(?<![^\\s])' : start === '//' ? '(?<!:)' : '';
			return `${guard}${escapeRegex(start)}[^\\n]*`;
		})
	];
	const strings = (definition.strings ?? []).map((quote) => stringPattern(quote, definition));
	const wordTail = definition.hyphenated ? '[\\p{L}\\p{N}_$-]*' : '[\\p{L}\\p{N}_$]*';
	const parts = [
		comments.length ? `(?<comment>${comments.join('|')})` : '',
		strings.length ? `(?<string>${strings.join('|')})` : '',
		`(?<word>[\\p{L}_$]${wordTail})`,
		'(?<number>\\p{N}+(?:\\.\\p{N}+)?(?![\\p{L}\\p{N}_$]))'
	];

	const words = (list = '') =>
		new Set((definition.ignoreCase ? list.toLowerCase() : list).split(' ').filter(Boolean));
	const lexer = {
		pattern: new RegExp(parts.filter(Boolean).join('|'), 'gu'),
		keywords: words(definition.keywords),
		literals: words(definition.literals)
	};
	lexers.set(definition, lexer);
	return lexer;
}

/** Wraps each match of `pattern` with `render`, and passes the text between to `rest`. */
function scan(
	code: string,
	pattern: RegExp,
	render: (match: RegExpMatchArray) => string,
	rest: (text: string) => string = escapeHtml
): string {
	let html = '';
	let last = 0;
	for (const match of code.matchAll(pattern)) {
		html += rest(code.slice(last, match.index)) + render(match);
		last = match.index + match[0].length;
	}
	return html + rest(code.slice(last));
}

function highlightSource(code: string, definition: CodeLanguageDefinition): string {
	const { pattern, keywords, literals } = getLexer(definition);
	return scan(code, pattern, (match) => {
		const text = match[0];
		const groups = match.groups ?? {};
		if (groups.comment !== undefined) return span('comment', text);
		if (groups.string !== undefined) return span('string', text);
		if (groups.number !== undefined) return span('number', text);
		const word = definition.ignoreCase ? text.toLowerCase() : text;
		if (keywords.has(word)) return span('keyword', text);
		if (literals.has(word)) return span('boolean', text);
		return escapeHtml(text);
	});
}

// A comment, or a tag. An opening tag cannot follow a word, so `Array<string>` is not one.
const MARKUP =
	/(<!--[\s\S]*?(?:-->|$))|(<\/|(?<![\w$])<)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\}|[^<>"'{}])*)>/g;
const ATTRIBUTE =
	/([A-Za-z_:@#][-\w:.|]*)(?:(=)("[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\}))?/g;

function highlightMarkup(code: string, definition: CodeLanguageDefinition): string {
	return scan(
		code,
		MARKUP,
		([text, comment, open, tagName, attributes]) => {
			if (comment) return span('comment', text);
			const selfClosing = attributes.endsWith('/');
			const body = selfClosing ? attributes.slice(0, -1) : attributes;
			const highlighted = scan(body, ATTRIBUTE, ([, name, equals, value]) =>
				equals
					? `${span('attr-name', name)}=${span('string', value)}`
					: span('attr-name', name)
			);
			return (
				span('punctuation', open) +
				span('tag', tagName) +
				highlighted +
				span('punctuation', selfClosing ? '/>' : '>')
			);
		},
		(text) => highlightSource(text, definition)
	);
}

function highlightDiff(code: string): string {
	return code
		.split('\n')
		.map((line) => {
			if (/^(@@|diff |index |\+\+\+ |--- )/.test(line)) return span('comment', line);
			if (line.startsWith('+')) return span('inserted', line);
			if (line.startsWith('-')) return span('deleted', line);
			return escapeHtml(line);
		})
		.join('\n');
}

const MARKDOWN = /(<!--[\s\S]*?-->)|(^```[\s\S]*?^```|`[^`\n]*`)|(^#{1,6} [^\n]*)/gm;

export function highlightCodeToHtml(code: string, language?: string | null): string {
	const id = resolveLanguage(language);
	const definition = id ? LANGUAGES[id] : undefined;

	switch (definition ? (definition.mode ?? 'code') : 'plain') {
		case 'markup':
			return highlightMarkup(code, definition!);
		case 'diff':
			return highlightDiff(code);
		case 'markdown':
			return scan(code, MARKDOWN, ([text, comment, fence]) =>
				span(comment ? 'comment' : fence ? 'string' : 'keyword', text)
			);
		case 'code':
			return highlightSource(code, definition!);
		default:
			return escapeHtml(code);
	}
}

function getCodeLanguage(pre: HTMLElement, code: HTMLElement): string {
	const fromData = pre.dataset.language;
	if (fromData) {
		return fromData;
	}

	const languageClass = Array.from(code.classList).find((className) => className.startsWith('language-'));
	return languageClass ? languageClass.replace('language-', '') : 'plaintext';
}

export function decorateCodeBlocks(root: ParentNode): void {
	const codeNodes = Array.from(root.querySelectorAll('pre code'));

	for (const codeNode of codeNodes) {
		const codeElement = codeNode as HTMLElement;
		const pre = codeElement.parentElement;
		if (!pre || pre.closest('.cms-code-block')) {
			continue;
		}

		const language = getCodeLanguage(pre as HTMLElement, codeElement);
		const languageLabel = getLanguageLabel(language);
		const rawCode = codeElement.textContent ?? '';

		codeElement.dataset.rawCode = rawCode;
		codeElement.innerHTML = highlightCodeToHtml(rawCode, language);

		const wrapper = document.createElement('div');
		wrapper.className = 'cms-code-block';
		wrapper.dataset.language = languageLabel;

		const toolbar = document.createElement('div');
		toolbar.className = 'cms-code-block-toolbar';

		const label = document.createElement('span');
		label.className = 'cms-code-block-language';
		label.textContent = languageLabel;

		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'cms-code-block-copy';
		button.dataset.copyCode = 'true';
		button.dataset.defaultLabel = 'Copy';
		button.setAttribute('aria-label', `Copy ${languageLabel} code`);
		button.textContent = 'Copy';

		toolbar.append(label, button);
		pre.replaceWith(wrapper);
		wrapper.append(toolbar, pre);
	}
}

const resetTimers = new WeakMap<HTMLButtonElement, number>();

async function writeTextToClipboard(value: string): Promise<void> {
	if (navigator.clipboard?.writeText) {
		await navigator.clipboard.writeText(value);
		return;
	}

	const textArea = document.createElement('textarea');
	textArea.value = value;
	textArea.setAttribute('readonly', 'true');
	textArea.style.position = 'fixed';
	textArea.style.opacity = '0';
	document.body.append(textArea);
	textArea.select();
	document.execCommand('copy');
	textArea.remove();
}

function setButtonState(button: HTMLButtonElement, label: string, state: string): void {
	const existingTimer = resetTimers.get(button);
	if (existingTimer) {
		window.clearTimeout(existingTimer);
	}

	button.textContent = label;
	button.dataset.copyState = state;

	const timer = window.setTimeout(() => {
		button.textContent = button.dataset.defaultLabel || 'Copy';
		button.dataset.copyState = 'idle';
		resetTimers.delete(button);
	}, 1800);

	resetTimers.set(button, timer);
}

export function attachCodeBlockCopy(root: HTMLElement): () => void {
	const handleClick = async (event: Event) => {
		const target = event.target;
		if (!(target instanceof HTMLElement)) {
			return;
		}

		const button = target.closest('[data-copy-code]');
		if (!(button instanceof HTMLButtonElement) || !root.contains(button)) {
			return;
		}

		const codeElement = button.closest('.cms-code-block')?.querySelector('pre code');
		const rawCode = codeElement instanceof HTMLElement ? codeElement.dataset.rawCode || codeElement.textContent || '' : '';
		if (!rawCode) {
			return;
		}

		try {
			await writeTextToClipboard(rawCode);
			setButtonState(button, 'Copied', 'copied');
		} catch {
			setButtonState(button, 'Retry', 'error');
		}
	};

	root.addEventListener('click', handleClick);

	return () => {
		root.removeEventListener('click', handleClick);
	};
}

/**
 * Wrap every bare <table> in the root that isn't already inside a scroll
 * wrapper so the table can scroll horizontally on narrow viewports instead
 * of breaking the page layout.
 */
export function wrapTablesForScroll(root: ParentNode): void {
	const tables = Array.from(root.querySelectorAll('table'));
	for (const table of tables) {
		if (table.closest('.cms-table-scroll')) {
			continue;
		}
		const wrapper = document.createElement('div');
		wrapper.className = 'cms-table-scroll';
		table.replaceWith(wrapper);
		wrapper.append(table);
	}
}

export function enhanceCodeBlocks(node: HTMLElement): { update: () => void; destroy: () => void; } {
	decorateCodeBlocks(node);
	wrapTablesForScroll(node);
	const cleanup = attachCodeBlockCopy(node);

	return {
		update() {
			decorateCodeBlocks(node);
			wrapTablesForScroll(node);
		},
		destroy() {
			cleanup();
		}
	};
}