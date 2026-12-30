/**
 * Read the theme colours from src/app.css, so that the contrast check and its
 * test see the colours the site uses and not a copy of them.
 */

const NAMES = {
	background: 'background',
	text: 'text',
	primary: 'primary',
	surface: 'surface',
	textSecondary: 'text-secondary',
	border: 'border'
};

/**
 * The `--color-*` declarations of the first rule with exactly this selector.
 * @param {string} css
 * @param {string} selector
 * @returns {Map<string, string>}
 */
function declarations(css, selector) {
	const escaped = selector.replace(/[[\]]/g, '\\$&');
	const block = css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`));
	if (!block) throw new Error(`theme-css: no ${selector} rule in the stylesheet`);
	return new Map(
		[...block[1].matchAll(/--color-([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
	);
}

/**
 * @param {string} source the text of app.css
 * @returns {{ light: import('../src/lib/utils/contrast').ThemeColors, dark: import('../src/lib/utils/contrast').ThemeColors }}
 */
function parseThemes(source) {
	const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
	const light = declarations(css, ':root');
	const dark = new Map([...light, ...declarations(css, "[data-theme='dark']")]);
	const pick = (
		/** @type {Map<string, string>} */ colours,
		/** @type {string} */ theme
	) =>
		/** @type {import('../src/lib/utils/contrast').ThemeColors} */ (
		/** @type {unknown} */ (Object.fromEntries(
			Object.entries(NAMES).map(([key, name]) => {
				if (!colours.has(name)) throw new Error(`theme-css: ${theme} has no --color-${name}`);
				return [key, colours.get(name)];
			})
		)));
	return { light: pick(light, 'light'), dark: pick(dark, 'dark') };
}

module.exports = { parseThemes };
