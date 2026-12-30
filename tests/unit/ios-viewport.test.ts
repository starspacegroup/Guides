import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return sources(path);
		return /\.(svelte|css)$/.test(name) ? [path] : [];
	});
}

// Auth and setup pages belong to another change.
const styles = sources('src')
	.filter((f) => !/routes\/(auth|setup)\//.test(f))
	.map((file) => ({
		file,
		css: file.endsWith('.css')
			? readFileSync(file, 'utf8')
			: (readFileSync(file, 'utf8').split('<style')[1] ?? '')
	}));

const lines = (pattern: RegExp) =>
	styles.flatMap(({ file, css }) =>
		css
			.split('\n')
			.map((line, i, all) => ({ line: line.trim(), before: all[i - 1]?.trim() ?? '' }))
			.filter(({ line }) => pattern.test(line))
			.map((entry) => ({ ...entry, file }))
	);

describe('iOS Safari viewport rules', () => {
	it('covers the whole screen, so the safe-area insets are real', () => {
		expect(readFileSync('src/app.html', 'utf8')).toContain('viewport-fit=cover');
		expect(readFileSync('src/app.css', 'utf8')).toMatch(/max\([^;]*env\(safe-area-inset-bottom\)/);
	});

	it('follows every full-height vh with an svh line', () => {
		const missing = styles.flatMap(({ file, css }) => {
			const all = css.split('\n').map((l) => l.trim());
			return all
				.filter((line, i) => /^(min-)?height:.*100d?vh/.test(line) && !all[i + 1]?.includes('svh'))
				.map((line) => `${file}: ${line}`);
		});
		expect(missing).toEqual([]);
	});

	it('gives grid columns a zero minimum', () => {
		const bare = lines(/^grid-template-columns:/)
			.filter(({ line }) => /(^|[\s,(:])1fr\b/.test(line.replace(/minmax\([^)]*\)/g, '')))
			.map(({ file, line }) => `${file}: ${line}`);
		expect(bare).toEqual([]);
	});

	it('keeps inputs at 16px or more on touch screens, so focus does not zoom', () => {
		expect(readFileSync('src/app.css', 'utf8')).toMatch(
			/@media \(pointer: coarse\) \{\s*input,\s*select,\s*textarea[^}]*font-size: max\(16px, 1em\) !important/
		);
	});
});
