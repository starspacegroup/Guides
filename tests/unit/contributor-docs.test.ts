/**
 * The contributor guides stay true to the repository.
 * The rule is the site's own guide: launch/write-contributor-guides.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const scripts = JSON.parse(read('package.json')).scripts as Record<string, string>;

const guides = [
	'README.md',
	'CONTRIBUTING.md',
	'docs/writing-a-guide.md',
	'docs/changing-the-code.md',
	'AGENTS.md'
];
const pointers = ['CLAUDE.md', '.github/copilot-instructions.md'];
const all = [...guides, ...pointers, '.github/pull_request_template.md'];

describe('contributor guides', () => {
	it.each(all)('%s exists', (file) => {
		expect(existsSync(join(root, file))).toBe(true);
	});

	it.each(all)('%s names only commands that exist', (file) => {
		for (const [, script] of read(file).matchAll(/bun run ([a-z][a-z0-9:]*)/g)) {
			expect(scripts, `${file}: bun run ${script}`).toHaveProperty([script]);
		}
	});

	it.each(all)('%s links only to files that exist', (file) => {
		for (const [, link] of read(file).matchAll(/\]\(([^)#\s]+)[^)]*\)/g)) {
			// Web links and sibling repositories are outside this checkout.
			if (/^(https?:|mailto:|\.\.\/(\.\.\/)?(NebulaKit|nabu|sortalizer|CLAUDE))/.test(link))
				continue;
			expect(existsSync(join(root, dirname(file), link)), `${file} -> ${link}`).toBe(true);
		}
	});

	it('starts at CONTRIBUTING.md, which the README links', () => {
		expect(read('README.md')).toContain('](CONTRIBUTING.md)');
		const start = read('CONTRIBUTING.md');
		for (const target of ['docs/writing-a-guide.md', 'docs/changing-the-code.md', 'AGENTS.md']) {
			expect(start).toContain(`](${target})`);
		}
	});

	it('gives people the checks that CI runs', () => {
		const ci = read('.github/workflows/ci.yml');
		for (const [, script] of ci.matchAll(/run: bun run ([a-z:]+)/g)) {
			expect(read('CONTRIBUTING.md')).toContain(`bun run ${script}`);
		}
	});

	it.each(pointers)('%s points to AGENTS.md instead of copying it', (file) => {
		const text = read(file);
		expect(text).toContain('AGENTS.md');
		expect(text.split('\n').length).toBeLessThan(30);
	});

	// Wrangler 4 applies to the local database unless told otherwise.
	it('publishes and lists migrations on the remote database', () => {
		expect(scripts['db:migrate']).toContain('--remote');
		expect(scripts['db:migrate:list']).toContain('--remote');
		expect(scripts['db:migrate:local']).toContain('--local');
	});
});
