/**
 * The one table of code block languages. The highlighter and the editor's
 * language picker both read it, so they cannot drift apart. To add a language,
 * add an entry here; no highlighter code changes.
 */

export interface CodeLanguageDefinition {
	label: string;
	/** Heading for the editor picker. */
	group: string;
	/** Other fence names that mean this language. */
	aliases?: string[];
	/** Space-separated words. */
	keywords?: string;
	/** Space-separated words shown as literals (true, nil, None). */
	literals?: string;
	ignoreCase?: boolean;
	lineComments?: string[];
	/** `#` is a comment only at the start of a line or after a space. */
	spacedHash?: boolean;
	blockComments?: [open: string, close: string][];
	/**
	 * String delimiters. A backtick or a triple quote may span lines. `char`
	 * is a single quoted character, for languages where `'a` is not a string.
	 */
	strings?: string[];
	/** Quoted strings may span lines. */
	multilineStrings?: boolean;
	/** A quote right after a letter is an apostrophe, not a string. */
	apostrophes?: boolean;
	/** A backslash outside a string escapes the next character. */
	escapes?: boolean;
	/** `<<TAG` starts a block of text that ends at `TAG`. */
	heredocs?: boolean;
	/** `-` is part of a word. */
	hyphenated?: boolean;
	/** How the source is read. Default is `code`. */
	mode?: 'code' | 'markup' | 'diff' | 'markdown' | 'plain';
}

const WEB = 'Web and apps';
const SYSTEMS = 'Systems';
const VM = 'JVM and .NET';
const SCRIPTS = 'Scripting and shells';
const DATA = 'Data and config';
const OTHER = 'Other';

const QUOTES = ['"', "'"];
const C_COMMENTS: Pick<CodeLanguageDefinition, 'lineComments' | 'blockComments'> = {
	lineComments: ['//'],
	blockComments: [['/*', '*/']]
};
const HASH: Pick<CodeLanguageDefinition, 'lineComments' | 'spacedHash'> = {
	lineComments: ['#'],
	spacedHash: true
};
const BOOL = 'true false';
const NULLISH = 'true false null';

const JS_KEYWORDS =
	'async await break case catch class const continue default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while yield';
const TS_KEYWORDS = `${JS_KEYWORDS} abstract as declare enum implements interface keyof namespace private protected public readonly satisfies type`;
const JS_LITERALS = 'true false null undefined';
const SCRIPT: CodeLanguageDefinition = {
	label: '',
	group: WEB,
	...C_COMMENTS,
	strings: [...QUOTES, '`'],
	literals: JS_LITERALS
};
const CSS_KEYWORDS = 'display position background color border padding margin grid flex';
const SHELL: CodeLanguageDefinition = {
	label: '',
	group: SCRIPTS,
	...HASH,
	strings: QUOTES,
	multilineStrings: true,
	escapes: true,
	heredocs: true,
	literals: BOOL,
	keywords:
		'if then elif else fi for while until do done case esac function in local return export readonly'
};

export const LANGUAGES: Record<string, CodeLanguageDefinition> = {
	plaintext: { label: 'Plain text', group: OTHER, aliases: ['text', 'txt'], mode: 'plain' },

	ts: { ...SCRIPT, label: 'TypeScript', aliases: ['typescript'], keywords: TS_KEYWORDS },
	tsx: { ...SCRIPT, label: 'TSX', keywords: TS_KEYWORDS },
	js: {
		...SCRIPT,
		label: 'JavaScript',
		aliases: ['javascript', 'mjs', 'cjs'],
		keywords: JS_KEYWORDS
	},
	jsx: { ...SCRIPT, label: 'JSX', keywords: JS_KEYWORDS },
	html: { label: 'HTML', group: WEB, mode: 'markup' },
	svelte: { ...SCRIPT, label: 'Svelte', keywords: TS_KEYWORDS, mode: 'markup' },
	vue: { ...SCRIPT, label: 'Vue', keywords: TS_KEYWORDS, mode: 'markup' },
	astro: { ...SCRIPT, label: 'Astro', keywords: TS_KEYWORDS, mode: 'markup' },
	css: {
		label: 'CSS',
		group: WEB,
		blockComments: [['/*', '*/']],
		strings: QUOTES,
		keywords: CSS_KEYWORDS,
		hyphenated: true
	},
	scss: {
		label: 'SCSS',
		group: WEB,
		...C_COMMENTS,
		strings: QUOTES,
		keywords: CSS_KEYWORDS,
		literals: NULLISH,
		hyphenated: true
	},
	less: {
		label: 'Less',
		group: WEB,
		...C_COMMENTS,
		strings: QUOTES,
		keywords: CSS_KEYWORDS,
		literals: BOOL,
		hyphenated: true
	},

	rust: {
		label: 'Rust',
		group: SYSTEMS,
		aliases: ['rs'],
		...C_COMMENTS,
		strings: ['"', 'char'],
		literals: BOOL,
		keywords:
			'as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while'
	},
	go: {
		label: 'Go',
		group: SYSTEMS,
		aliases: ['golang'],
		...C_COMMENTS,
		strings: ['"', 'char', '`'],
		literals: 'true false nil',
		keywords:
			'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'
	},
	c: {
		label: 'C',
		group: SYSTEMS,
		aliases: ['h'],
		...C_COMMENTS,
		strings: ['"', 'char'],
		literals: 'true false NULL',
		keywords:
			'auto break case char const continue default do double else enum extern float for goto if inline int long return short signed sizeof static struct switch typedef union unsigned void volatile while'
	},
	cpp: {
		label: 'C++',
		group: SYSTEMS,
		aliases: ['c++', 'cc', 'hpp'],
		...C_COMMENTS,
		strings: ['"', 'char'],
		literals: 'true false nullptr NULL',
		keywords:
			'auto bool break case catch char class const constexpr continue default delete do double else enum explicit float for friend if inline int long namespace new operator private protected public return short sizeof static struct switch template this throw try typedef typename union unsigned using virtual void volatile while'
	},
	zig: {
		label: 'Zig',
		group: SYSTEMS,
		lineComments: ['//'],
		strings: ['"', 'char'],
		literals: 'true false null undefined',
		keywords:
			'align and async await break catch comptime const continue defer else enum errdefer error export extern fn for if inline or orelse pub return struct switch test try union unreachable usingnamespace var volatile while'
	},
	swift: {
		label: 'Swift',
		group: SYSTEMS,
		...C_COMMENTS,
		strings: ['"""', '"'],
		literals: 'true false nil',
		keywords:
			'actor as associatedtype async await break case catch class continue default defer do else enum extension fileprivate for func guard if import in init internal is let mutating private protocol public repeat return self static struct switch throw throws try typealias var where while'
	},

	java: {
		label: 'Java',
		group: VM,
		...C_COMMENTS,
		strings: ['"""', '"', 'char'],
		literals: NULLISH,
		keywords:
			'abstract boolean break byte case catch char class continue default do double else enum extends final finally float for if implements import instanceof int interface long new package private protected public record return short static super switch synchronized this throw throws try var void volatile while'
	},
	kotlin: {
		label: 'Kotlin',
		group: VM,
		aliases: ['kt'],
		...C_COMMENTS,
		strings: ['"""', '"', 'char'],
		literals: NULLISH,
		keywords:
			'as break class companion continue data do else enum for fun if import in interface internal is object override package private protected public return sealed suspend super this throw try typealias val var when while'
	},
	scala: {
		label: 'Scala',
		group: VM,
		...C_COMMENTS,
		strings: ['"""', '"', 'char'],
		literals: NULLISH,
		keywords:
			'abstract case catch class def do else enum extends final finally for given if implicit import lazy match new object override package private protected return sealed super then this throw trait try type using val var while with yield'
	},
	csharp: {
		label: 'C#',
		group: VM,
		aliases: ['c#', 'cs'],
		...C_COMMENTS,
		strings: ['"', 'char'],
		literals: NULLISH,
		keywords:
			'abstract as async await base bool break case catch char class const continue decimal default delegate do double else enum event explicit extern finally float for foreach if implicit in int interface internal is lock long namespace new object operator out override params private protected public readonly record ref return sealed short static string struct switch this throw try typeof uint ulong using var virtual void while'
	},

	bash: { ...SHELL, label: 'Bash', aliases: ['shell', 'zsh'] },
	sh: { ...SHELL, label: 'Shell' },
	fish: {
		label: 'Fish',
		group: SCRIPTS,
		...HASH,
		strings: QUOTES,
		multilineStrings: true,
		escapes: true,
		literals: BOOL,
		keywords:
			'and begin break case continue else end for function if in not or return set switch while'
	},
	powershell: {
		label: 'PowerShell',
		group: SCRIPTS,
		aliases: ['ps1', 'pwsh'],
		...HASH,
		blockComments: [['<#', '#>']],
		strings: QUOTES,
		ignoreCase: true,
		literals: '$true $false $null',
		keywords:
			'begin break catch class continue do else elseif end finally for foreach function if in param process return switch throw try until while'
	},
	python: {
		label: 'Python',
		group: SCRIPTS,
		aliases: ['py'],
		lineComments: ['#'],
		strings: ['"""', "'''", ...QUOTES],
		literals: 'True False None',
		keywords:
			'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'
	},
	ruby: {
		label: 'Ruby',
		group: SCRIPTS,
		aliases: ['rb'],
		...HASH,
		strings: QUOTES,
		literals: 'true false nil',
		keywords:
			'alias and begin break case class def defined do else elsif end ensure for if in module next not or redo require rescue retry return self super then undef unless until when while yield'
	},
	php: {
		label: 'PHP',
		group: SCRIPTS,
		lineComments: ['//', '#'],
		blockComments: [['/*', '*/']],
		strings: QUOTES,
		ignoreCase: true,
		literals: NULLISH,
		keywords:
			'abstract array as break case catch class clone const continue declare default do echo else elseif enum extends final finally fn for foreach function global if implements include instanceof interface match namespace new private protected public readonly require return static switch throw trait try use while yield'
	},
	perl: {
		label: 'Perl',
		group: SCRIPTS,
		aliases: ['pl'],
		...HASH,
		strings: QUOTES,
		keywords:
			'do else elsif for foreach if last local my next our package return sub unless until use while'
	},
	lua: {
		label: 'Lua',
		group: SCRIPTS,
		lineComments: ['--'],
		blockComments: [['--[[', ']]']],
		strings: QUOTES,
		literals: 'true false nil',
		keywords:
			'and break do else elseif end for function goto if in local not or repeat return then until while'
	},

	json: {
		label: 'JSON',
		group: DATA,
		aliases: ['jsonc'],
		...C_COMMENTS,
		strings: ['"'],
		literals: NULLISH
	},
	yaml: {
		label: 'YAML',
		group: DATA,
		aliases: ['yml'],
		...HASH,
		strings: QUOTES,
		apostrophes: true,
		literals: NULLISH,
		hyphenated: true
	},
	toml: {
		label: 'TOML',
		group: DATA,
		...HASH,
		strings: ['"""', "'''", ...QUOTES],
		literals: BOOL,
		hyphenated: true
	},
	ini: {
		label: 'INI',
		group: DATA,
		lineComments: [';', '#'],
		spacedHash: true,
		strings: ['"'],
		literals: BOOL,
		hyphenated: true
	},
	xml: { label: 'XML', group: DATA, aliases: ['svg'], mode: 'markup' },
	sql: {
		label: 'SQL',
		group: DATA,
		lineComments: ['--'],
		blockComments: [['/*', '*/']],
		strings: QUOTES,
		multilineStrings: true,
		ignoreCase: true,
		literals: NULLISH,
		keywords:
			'select from where insert into update set delete join left right inner outer on order group by having limit offset values create table index view drop alter add primary key foreign references unique not and or as distinct union with'
	},
	graphql: {
		label: 'GraphQL',
		group: DATA,
		aliases: ['gql'],
		...HASH,
		strings: ['"""', '"'],
		literals: NULLISH,
		keywords:
			'directive enum extend fragment implements input interface mutation on query scalar schema subscription type union'
	},
	prisma: {
		label: 'Prisma',
		group: DATA,
		lineComments: ['//'],
		strings: ['"'],
		literals: NULLISH,
		keywords: 'datasource enum generator model type view'
	},
	dockerfile: {
		label: 'Dockerfile',
		group: DATA,
		aliases: ['docker', 'containerfile'],
		...HASH,
		strings: QUOTES,
		keywords:
			'ADD ARG AS CMD COPY ENTRYPOINT ENV EXPOSE FROM HEALTHCHECK LABEL ONBUILD RUN SHELL STOPSIGNAL USER VOLUME WORKDIR'
	},
	nginx: {
		label: 'Nginx',
		group: DATA,
		...HASH,
		strings: QUOTES,
		literals: 'on off',
		keywords:
			'events http server location upstream include listen server_name root index proxy_pass return rewrite if set map'
	},

	dart: {
		label: 'Dart',
		group: OTHER,
		...C_COMMENTS,
		strings: ['"""', "'''", ...QUOTES],
		literals: NULLISH,
		keywords:
			'abstract as async await break case catch class const continue default do else enum extends final finally for if implements import in is late new required return static super switch this throw try var void while with yield'
	},
	elixir: {
		label: 'Elixir',
		group: OTHER,
		aliases: ['ex', 'exs'],
		...HASH,
		strings: ['"""', ...QUOTES],
		literals: 'true false nil',
		keywords:
			'after alias case catch cond def defmacro defmodule defp defstruct do else end fn for if import receive require rescue try unless use when with'
	},
	haskell: {
		label: 'Haskell',
		group: OTHER,
		aliases: ['hs'],
		lineComments: ['--'],
		blockComments: [['{-', '-}']],
		strings: ['"', 'char'],
		literals: 'True False',
		keywords:
			'case class data deriving do else if import in infix instance let module newtype of then type where'
	},
	r: {
		label: 'R',
		group: OTHER,
		...HASH,
		strings: QUOTES,
		literals: 'TRUE FALSE NULL NA',
		keywords: 'break else for function if in library next repeat return while'
	},
	dafny: {
		label: 'Dafny',
		group: OTHER,
		aliases: ['dfy'],
		...C_COMMENTS,
		strings: ['"', 'char'],
		literals: NULLISH,
		keywords:
			'assert assume calc class const datatype decreases else ensures exists forall function ghost if import include invariant lemma match method modifies module predicate reads requires return returns type var while'
	},
	markdown: { label: 'Markdown', group: OTHER, aliases: ['md'], mode: 'markdown' },
	diff: { label: 'Diff', group: OTHER, aliases: ['patch'], mode: 'diff' }
};

const ALIASES = new Map<string, string>(
	Object.entries(LANGUAGES).flatMap(([id, definition]) =>
		(definition.aliases ?? []).map((alias): [string, string] => [alias, id])
	)
);

/** The table id for a fence name, or `null` when the language is unknown. */
export function resolveLanguage(language?: string | null): string | null {
	const name = language?.trim().toLowerCase() ?? '';
	if (Object.hasOwn(LANGUAGES, name)) return name;
	return ALIASES.get(name) ?? null;
}

/** The editor picker's options, grouped, plain text first. */
export const CODE_LANGUAGE_GROUPS: {
	group: string;
	options: { value: string; label: string }[];
}[] = [WEB, SYSTEMS, VM, SCRIPTS, DATA, OTHER].map((group) => ({
	group,
	options: Object.entries(LANGUAGES)
		.filter(([id, definition]) => definition.group === group && id !== 'plaintext')
		.map(([value, definition]) => ({ value, label: definition.label }))
}));
