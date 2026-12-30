import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { decorateCodeBlocks, highlightCodeToHtml } from './codeBlocks';
import { CODE_LANGUAGE_GROUPS, LANGUAGES, resolveLanguage } from './codeLanguages';
import { renderMarkdownToHtml } from './markdown';

const token = (type: string, text: string) => `<span class="token ${type}">${text}</span>`;
const textOf = (html: string) => {
	const node = document.createElement('div');
	node.innerHTML = html;
	return node.textContent;
};

// Each row: language, source, and the tokens the output must hold.
const cases: [string, string, [string, string][]][] = [
	[
		'rust',
		"fn f<'a>(x: &'a str) { let c = 'y'; } // done",
		[
			['keyword', 'fn'],
			['keyword', 'let'],
			['string', '&#39;y&#39;'],
			['comment', '// done']
		]
	],
	[
		'go',
		'func f() { return nil } /* c */',
		[
			['keyword', 'func'],
			['boolean', 'nil'],
			['comment', '/* c */']
		]
	],
	[
		'c',
		'int x = NULL; // n',
		[
			['keyword', 'int'],
			['boolean', 'NULL'],
			['comment', '// n']
		]
	],
	[
		'cpp',
		'class A { A* p = nullptr; };',
		[
			['keyword', 'class'],
			['boolean', 'nullptr']
		]
	],
	[
		'zig',
		'const x = "a"; // z',
		[
			['keyword', 'const'],
			['string', '&quot;a&quot;'],
			['comment', '// z']
		]
	],
	[
		'swift',
		'let x = nil // s',
		[
			['keyword', 'let'],
			['boolean', 'nil'],
			['comment', '// s']
		]
	],
	[
		'java',
		'public class A { Object o = null; }',
		[
			['keyword', 'public'],
			['boolean', 'null']
		]
	],
	[
		'kotlin',
		'val x = true // k',
		[
			['keyword', 'val'],
			['boolean', 'true'],
			['comment', '// k']
		]
	],
	[
		'scala',
		'object A { def f = 1 }',
		[
			['keyword', 'object'],
			['keyword', 'def'],
			['number', '1']
		]
	],
	[
		'csharp',
		'var x = "s"; // c',
		[
			['keyword', 'var'],
			['string', '&quot;s&quot;'],
			['comment', '// c']
		]
	],
	[
		'bash',
		'echo "$#" # it\'s fine\nif true; then',
		[
			['string', '&quot;$#&quot;'],
			['comment', '# it&#39;s fine'],
			['keyword', 'then']
		]
	],
	[
		'fish',
		'if true # f',
		[
			['keyword', 'if'],
			['comment', '# f']
		]
	],
	[
		'powershell',
		'ForEach ($a in $b) <# c #>',
		[
			['keyword', 'ForEach'],
			['comment', '&lt;# c #&gt;']
		]
	],
	[
		'python',
		'x = None if True else "a"  # p',
		[
			['boolean', 'None'],
			['boolean', 'True'],
			['keyword', 'else'],
			['comment', '# p']
		]
	],
	[
		'ruby',
		'def a; nil end # r',
		[
			['keyword', 'def'],
			['boolean', 'nil'],
			['comment', '# r']
		]
	],
	[
		'php',
		'echo null; # p',
		[
			['keyword', 'echo'],
			['boolean', 'null'],
			['comment', '# p']
		]
	],
	[
		'perl',
		"my $x = 'a'; # p",
		[
			['keyword', 'my'],
			['string', '&#39;a&#39;'],
			['comment', '# p']
		]
	],
	[
		'lua',
		'local x = nil -- l\n--[[ long\ntext ]]',
		[
			['keyword', 'local'],
			['boolean', 'nil'],
			['comment', '-- l'],
			['comment', '--[[ long\ntext ]]']
		]
	],
	[
		'yaml',
		"name: it's true # y\nk: 'v'",
		[
			['boolean', 'true'],
			['comment', '# y'],
			['string', '&#39;v&#39;']
		]
	],
	[
		'toml',
		'a = false # t',
		[
			['boolean', 'false'],
			['comment', '# t']
		]
	],
	[
		'ini',
		'a = 1 ; i',
		[
			['number', '1'],
			['comment', '; i']
		]
	],
	[
		'graphql',
		'query Q { a } # g',
		[
			['keyword', 'query'],
			['comment', '# g']
		]
	],
	[
		'prisma',
		'model A { id Int } // p',
		[
			['keyword', 'model'],
			['comment', '// p']
		]
	],
	[
		'dockerfile',
		'FROM node:22 # base',
		[
			['keyword', 'FROM'],
			['comment', '# base']
		]
	],
	[
		'nginx',
		'server { listen 80; gzip on; }',
		[
			['keyword', 'server'],
			['number', '80'],
			['boolean', 'on']
		]
	],
	[
		'scss',
		'.a { color: red; // s\n}',
		[
			['keyword', 'color'],
			['comment', '// s']
		]
	],
	[
		'less',
		'.a { margin: 0; /* l */ }',
		[
			['keyword', 'margin'],
			['comment', '/* l */']
		]
	],
	[
		'dart',
		'final x = null; // d',
		[
			['keyword', 'final'],
			['boolean', 'null']
		]
	],
	[
		'elixir',
		'defmodule A do nil end # e',
		[
			['keyword', 'defmodule'],
			['boolean', 'nil'],
			['comment', '# e']
		]
	],
	[
		'haskell',
		"data A = A -- h\nx' = True",
		[
			['keyword', 'data'],
			['comment', '-- h'],
			['boolean', 'True']
		]
	],
	[
		'r',
		'x <- TRUE # r',
		[
			['boolean', 'TRUE'],
			['comment', '# r']
		]
	],
	[
		'dafny',
		'lemma L() ensures true {} // d',
		[
			['keyword', 'lemma'],
			['keyword', 'ensures'],
			['boolean', 'true']
		]
	],
	[
		'sql',
		"SELECT 'a--b' FROM t -- q",
		[
			['keyword', 'SELECT'],
			['string', '&#39;a--b&#39;'],
			['comment', '-- q']
		]
	],
	[
		'json',
		'{"url": "https://x.test", "a": null}',
		[
			['string', '&quot;https://x.test&quot;'],
			['boolean', 'null']
		]
	],
	[
		'markdown',
		'# Title\nuse `bun`\n<!-- m -->',
		[
			['keyword', '# Title'],
			['string', '`bun`'],
			['comment', '&lt;!-- m --&gt;']
		]
	],
	[
		'diff',
		'@@ -1 +1 @@\n-old\n+new',
		[
			['comment', '@@ -1 +1 @@'],
			['deleted', '-old'],
			['inserted', '+new']
		]
	],
	[
		'html',
		'<!-- h -->\n<a href="/x" hidden/><p>don\'t</p>',
		[
			['comment', '&lt;!-- h --&gt;'],
			['tag', 'a'],
			['attr-name', 'href'],
			['string', '&quot;/x&quot;'],
			['punctuation', '/&gt;']
		]
	],
	[
		'svelte',
		'<script>\n  const a: Array<string> = []; // s\n</script>\n<b on:click={() => go()}>x</b>',
		[
			['tag', 'script'],
			['keyword', 'const'],
			['comment', '// s'],
			['attr-name', 'on:click']
		]
	],
	[
		'vue',
		'<div :id="x"></div>',
		[
			['tag', 'div'],
			['attr-name', ':id']
		]
	],
	[
		'astro',
		'const t = 1;\n<h1>{t}</h1>',
		[
			['keyword', 'const'],
			['tag', 'h1']
		]
	],
	['tsx', 'const a = <p>{x}</p>; // t', [['keyword', 'const'], ['comment', '// t']]],
	['jsx', 'return <b id="i" />;', [['keyword', 'return'], ['string', '&quot;i&quot;']]],
	[
		'xml',
		'<a b="c">d</a>',
		[
			['tag', 'a'],
			['attr-name', 'b']
		]
	]
];

describe('code languages', () => {
	it.each(cases)('highlights %s', (language, source, tokens) => {
		const html = highlightCodeToHtml(source, language);
		for (const [type, text] of tokens) expect(html).toContain(token(type, text));
		expect(textOf(html)).toBe(source);
	});

	it.each(['svelte', 'vue', 'astro', 'html'])(
		'reads apostrophes and words in %s page text as plain text',
		(language) => {
			const source = "<p>Don't stop, it's fine for you</p>";
			const html = highlightCodeToHtml(source, language);
			expect(html).not.toContain('token string');
			expect(html).not.toContain('token keyword');
		}
	);

	it('still highlights script bodies and expressions in markup', () => {
		const html = highlightCodeToHtml(
			"<script>\nconst s = '<p>'; // c\n</script>\n<p>if {await go('x')}</p>",
			'svelte'
		);
		expect(html).toContain(token('string', '&#39;&lt;p&gt;&#39;'));
		expect(html).toContain(token('comment', '// c'));
		expect(html).toContain(token('keyword', 'await'));
		expect(html).not.toContain(token('keyword', 'if'));
	});

	it('does not open a string at an escaped quote in a shell', () => {
		const html = highlightCodeToHtml("echo it\\'s done # note\nif true; then echo 'x'; fi", 'bash');
		expect(html).toContain(token('comment', '# note'));
		expect(html).toContain(token('keyword', 'then'));
		expect(html).toContain(token('string', '&#39;x&#39;'));
	});

	it('reads a heredoc body as text and carries on after it', () => {
		const source = "cat <<'EOF' > f # out\nDon't\nEOF\nif true; then echo 'x'; fi";
		const html = highlightCodeToHtml(source, 'bash');
		expect(html).toContain(token('comment', '# out'));
		expect(html).toContain(token('string', 'Don&#39;t\nEOF'));
		expect(html).toContain(token('keyword', 'then'));
		expect(textOf(html)).toBe(source);
	});

	it('does not read a shift or a here-string as a heredoc', () => {
		for (const source of ['echo $((1 << n))\nif x; then y; fi', 'cat <<<word\nif x; then y; fi']) {
			expect(highlightCodeToHtml(source, 'bash')).toContain(token('keyword', 'then'));
		}
	});

	it.each(['1.5rem', '0.5em', '100%', '1.5e-3', '0x1F', '10u32'])('keeps %s whole', (number) => {
		expect(highlightCodeToHtml(`a: ${number};`, 'css')).toContain(token('number', number));
	});

	it('highlights literals in PowerShell and uppercase ones in PHP', () => {
		expect(highlightCodeToHtml('$a = $True', 'powershell')).toContain(token('boolean', '$True'));
		expect(highlightCodeToHtml('return TRUE;', 'php')).toContain(token('boolean', 'TRUE'));
	});

	it('does not read a type parameter as a tag', () => {
		expect(highlightCodeToHtml('let a: Array<string>;', 'svelte')).not.toContain('token tag');
	});

	it.each([
		['typescript', 'ts'],
		['javascript', 'js'],
		['py', 'python'],
		['shell', 'bash'],
		['zsh', 'bash'],
		['yml', 'yaml'],
		['C++', 'cpp'],
		['c#', 'csharp'],
		['golang', 'go']
	])('resolves the alias %s', (alias, id) => {
		expect(resolveLanguage(alias)).toBe(id);
	});

	it('leaves an unknown language as escaped text under its own name', () => {
		expect(highlightCodeToHtml('if <x> "y"', 'brainfog')).toBe('if &lt;x&gt; &quot;y&quot;');
		expect(resolveLanguage('constructor')).toBeNull();

		const root = document.createElement('div');
		root.innerHTML = '<pre><code class="language-brainfog">a</code></pre>';
		decorateCodeBlocks(root);
		expect(root.querySelector('.cms-code-block-language')?.textContent).toBe('BRAINFOG');
	});

	it('keeps c++ and c# fences through Markdown', () => {
		for (const name of ['c++', 'c#']) {
			expect(renderMarkdownToHtml(`\`\`\`${name}\nint x;\n\`\`\``)).toContain(
				`data-language="${name}"`
			);
		}
	});

	it('offers every language in the picker except plain text, which the editor lists first', () => {
		const offered = CODE_LANGUAGE_GROUPS.flatMap(({ options }) => options.map((o) => o.value));
		expect(offered.sort()).toEqual(
			Object.keys(LANGUAGES)
				.filter((id) => id !== 'plaintext')
				.sort()
		);
	});

	it('gives each alias to one language only', () => {
		const names = Object.entries(LANGUAGES).flatMap(([id, d]) => [id, ...(d.aliases ?? [])]);
		expect(new Set(names).size).toBe(names.length);
	});

	// The reader copies what they see, so highlighting must never add or lose a character.
	it('never changes the text of the code, in any language', () => {
		const piece = fc.constantFrom(
			...[
				'a',
				'if',
				'1',
				' ',
				'\n',
				'"',
				"'",
				'`',
				'\\',
				'#',
				'//',
				'/*',
				'*/',
				'--',
				'{',
				'}',
				'<',
				'>',
				'</',
				'/>',
				'<!--',
				'-->',
				'=',
				'&',
				'+',
				'-',
				'@@',
				'```',
				'.',
				'$',
				'"""',
				'<#',
				'#>',
				'é',
				'😀',
				'<<',
				'EOF',
				'<script>',
				'</script>',
				'(',
				')'
			]
		);
		const source = fc.array(piece, { maxLength: 30 }).map((pieces) => pieces.join(''));
		fc.assert(
			fc.property(source, fc.constantFrom(...Object.keys(LANGUAGES)), (code, language) => {
				const html = highlightCodeToHtml(code, language);
				expect(textOf(html)).toBe(code);
				expect(html.replace(/<span class="token [a-z-]+">|<\/span>/g, '')).not.toContain('<');
			}),
			{ numRuns: 3000 }
		);
	});
});
