import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseThemes } from '../../scripts/theme-css.cjs';
import { checkContrast, validateThemeContrast } from '../../src/lib/utils/contrast';

const themes = parseThemes(readFileSync(resolve(process.cwd(), 'src/app.css'), 'utf8'));

describe('Theme Contrast Validation', () => {
	it.each(['light', 'dark'] as const)('the %s theme in app.css meets WCAG AA', (name) => {
		const result = validateThemeContrast(themes[name], name);
		expect(result.failedChecks.map((check) => check.message)).toEqual([]);
	});

	it('reads the colours from the stylesheet, not from a copy', () => {
		const parsed = parseThemes(`
			:root { --color-background: #fff; --color-text: #000; --color-primary: #00f;
				--color-surface: #eee; /* --color-border: #bad; */ --color-text-secondary: #999;
				--color-border: #ccc; }
			[data-theme='dark'] { --color-background: #111; }
		`);
		expect(parsed.light.textSecondary).toBe('#999');
		expect(parsed.light.border).toBe('#ccc');
		expect(parsed.dark.background).toBe('#111');
		expect(parsed.dark.text).toBe('#000');
		expect(validateThemeContrast(parsed.light, 'light').isValid).toBe(false);
	});

	it('refuses a stylesheet with a missing theme or colour', () => {
		expect(() => parseThemes('')).toThrow('no :root rule');
		expect(() => parseThemes(":root {} [data-theme='dark'] {}")).toThrow('has no --color-');
	});

	describe('checkContrast function', () => {
		it('should return warning for colors that only pass large text contrast', () => {
			// A contrast ratio between 3:1 and 4.5:1 - passes for large text but not normal
			// #767676 on white gives roughly 4.54:1, so we need something slightly lower
			// #757575 on #ffffff is approximately 4.41:1
			const result = checkContrast('#808080', '#ffffff');

			// Gray (#808080) on white has ~3.95:1 ratio - passes large, fails AA
			expect(result.passesAALarge).toBe(true);
			expect(result.passesAA).toBe(false);
			expect(result.warnings.length).toBe(2); // Both AA fail and large text only warnings
			expect(result.warnings[1]).toContain('only passes for large text');
		});

		it('should not add large text warning when contrast fails completely', () => {
			// Very low contrast - fails both AA and AALarge
			const result = checkContrast('#cccccc', '#ffffff');

			expect(result.passesAALarge).toBe(false);
			expect(result.passesAA).toBe(false);
			// Only one warning (AA fail), not the large text warning
			expect(result.warnings.length).toBe(1);
			expect(result.warnings[0]).toContain('Low contrast ratio');
		});

		it('should return no warnings for high contrast colors', () => {
			const result = checkContrast('#000000', '#ffffff');

			expect(result.passesAA).toBe(true);
			expect(result.passesAAA).toBe(true);
			expect(result.passesAALarge).toBe(true);
			expect(result.warnings.length).toBe(0);
		});
	});
});
