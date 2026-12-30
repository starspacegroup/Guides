import { cleanup, render } from '@testing-library/svelte';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { get } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkContrast } from '../../src/lib/utils/contrast';

const boot = readFileSync('src/app.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/)![1];

function runBoot(storage: unknown, dark: boolean) {
	const root = { attrs: {} as Record<string, string> };
	const doc = {
		documentElement: { setAttribute: (k: string, v: string) => (root.attrs[k] = v) }
	};
	const win = { matchMedia: () => ({ matches: dark }) };
	new Function('window', 'document', 'localStorage', boot)(win, doc, storage);
	return root.attrs['data-theme'];
}

const throwing = {
	getItem() {
		throw new Error('SecurityError');
	},
	setItem() {
		throw new Error('QuotaExceededError');
	}
};

afterEach(() => {
	cleanup();
	vi.resetModules();
});

describe('first paint', () => {
	it('survives storage that throws', () => {
		expect(runBoot(throwing, true)).toBe('dark');
		expect(runBoot(throwing, false)).toBe('light');
	});

	it('reads a bad stored value as system', () => {
		expect(runBoot({ getItem: () => 'blue' }, true)).toBe('dark');
		expect(runBoot({ getItem: () => 'light' }, true)).toBe('light');
	});
});

describe('theme store', () => {
	it('loads and changes when storage throws', async () => {
		vi.stubGlobal('localStorage', throwing);
		const theme = await import('../../src/lib/stores/theme');
		expect(get(theme.themePreference)).toBe('system');
		expect(() => theme.themePreference.set('dark')).not.toThrow();
		expect(get(theme.resolvedTheme)).toBe('dark');
	});

	it('follows changes from another tab, and reads a bad value as system', async () => {
		const theme = await import('../../src/lib/stores/theme');
		const from = (key: string | null, newValue: string | null) =>
			window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }));
		from('theme-preference', 'dark');
		expect(get(theme.themePreference)).toBe('dark');
		from('other', 'light');
		expect(get(theme.themePreference)).toBe('dark');
		from('theme-preference', 'nonsense');
		expect(get(theme.themePreference)).toBe('system');
		from('theme-preference', 'light');
		from(null, null);
		expect(get(theme.themePreference)).toBe('system');
	});
});

describe('theme toggle button', () => {
	it('names the next theme and draws both icons so CSS can pick at first paint', async () => {
		const Switcher = (await import('../../src/lib/components/ThemeSwitcher.svelte')).default;
		const theme = await import('../../src/lib/stores/theme');
		theme.themePreference.set('dark');
		const { container } = render(Switcher, { props: { simpleToggle: true } });
		const button = container.querySelector('button')!;
		expect(button.getAttribute('aria-label')).toBe('Switch to light theme');
		expect(button.querySelector('.icon-to-dark')).toBeTruthy();
		expect(button.querySelector('.icon-to-light')).toBeTruthy();
	});
});

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return sources(path);
		return /\.(svelte|css)$/.test(name) ? [path] : [];
	});
}

const css = readFileSync('src/app.css', 'utf8');

function tokens(selector: string): Record<string, string> {
	const start = css.indexOf(`${selector} {`);
	const block = css.slice(start, css.indexOf('\n}', start));
	return Object.fromEntries(
		[...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
	);
}

describe('theme tokens', () => {
	const light = tokens(':root');
	const dark = { ...light, ...tokens("[data-theme='dark']") };

	it('defines every variable the styles use', () => {
		const files = sources('src');
		const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
		const defined = new Set([...all.matchAll(/(--[\w-]+)\s*[:=]/g)].map((m) => m[1]));
		const missing = [...all.matchAll(/var\((--[\w-]+)/g)]
			.map((m) => m[1])
			.filter((name) => !defined.has(name) && !name.startsWith('--rainbow-'));
		expect([...new Set(missing)]).toEqual([]);
	});

	it('keeps literal colours out of components and pages', () => {
		const literal = /(#[0-9a-fA-F]{3,8}\b(?![^<]*>)|rgba?\(|:\s*(white|black)\b)/;
		const found = sources('src')
			.filter((f) => !/app\.css$|routes\/(auth|setup)\//.test(f))
			.flatMap((f) =>
				(readFileSync(f, 'utf8').split('<style')[1] ?? '')
					.split('\n')
					.filter((line) => literal.test(line))
					.map((line) => `${f}: ${line.trim()}`)
			);
		expect(found).toEqual([]);
	});

	const pairs: [string, string[]][] = [
		['--color-text', ['--color-background', '--color-surface']],
		['--color-text-secondary', ['--color-background', '--color-surface']],
		['--color-error-text', ['--color-background', '--color-surface']],
		['--color-success-text', ['--color-background', '--color-surface']],
		['--color-warning-text', ['--color-background', '--color-surface']],
		['--color-on-primary', ['--color-primary', '--color-primary-hover']],
		['--color-on-secondary', ['--color-secondary', '--color-secondary-hover']],
		['--color-on-error', ['--color-error', '--color-error-hover']],
		['--color-on-success', ['--color-success', '--color-success-hover']],
		['--color-on-warning', ['--color-warning', '--color-warning-hover']]
	];

	for (const [name, theme] of [
		['light', light],
		['dark', dark]
	] as const) {
		it(`meets AA in the ${name} theme`, () => {
			const failures = pairs.flatMap(([front, backs]) =>
				backs
					.map((back) => ({ front, back, ratio: checkContrast(theme[front], theme[back]).ratio }))
					.filter((r) => !(r.ratio >= 4.5))
			);
			expect(failures).toEqual([]);
		});
	}
});
