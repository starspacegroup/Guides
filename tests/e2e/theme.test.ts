import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

const theme = (page: Page) => page.locator('html');
const background = (page: Page) =>
	page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const toggle = (page: Page) =>
	page.getByRole('button', { name: /^Switch to (light|dark) theme$/ }).first();

async function hydrated(page: Page) {
	await expect(theme(page)).toHaveAttribute('data-app-hydrated', 'true', { timeout: 15000 });
}

/** Store a choice before any of the page's own code runs, once per tab. */
async function choose(page: Page, value: 'light' | 'dark') {
	await page.addInitScript((stored) => {
		if (sessionStorage.getItem('seeded')) return;
		sessionStorage.setItem('seeded', '1');
		localStorage.setItem('theme-preference', stored);
	}, value);
}

// With every script file blocked, only the inline script in app.html can set the theme: what it
// sets is what the first paint shows.
test.describe('theme at first paint', () => {
	const cases = [
		{ system: 'light', stored: 'dark', expected: 'dark' },
		{ system: 'dark', stored: 'light', expected: 'light' },
		{ system: 'dark', stored: null, expected: 'dark' },
		{ system: 'light', stored: null, expected: 'light' }
	] as const;

	for (const { system, stored, expected } of cases) {
		test(`is ${expected} with ${stored ?? 'nothing'} stored on a ${system} system`, async ({
			page
		}) => {
			await page.emulateMedia({ colorScheme: system });
			if (stored) await choose(page, stored);
			await page.route('**/*', (route) =>
				route.request().resourceType() === 'script' ? route.abort() : route.continue()
			);
			await page.goto('/');
			await expect(theme(page)).toHaveAttribute('data-theme', expected);
			await expect(theme(page)).not.toHaveAttribute('data-app-hydrated', 'true');
		});
	}
});

test('a chosen theme holds across client navigation and a full load', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await page.goto('/');
	await hydrated(page);
	const light = await background(page);
	await toggle(page).click();
	await expect(theme(page)).toHaveAttribute('data-theme', 'dark');
	await expect.poll(() => background(page)).not.toBe(light);

	await page.evaluate(() => Object.assign(window, { sameDocument: true }));
	await page
		.getByRole('contentinfo')
		.getByRole('link', { name: /privacy/i })
		.click();
	await expect(page).toHaveURL('/privacy');
	expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
	await expect(theme(page)).toHaveAttribute('data-theme', 'dark');

	await page.goto('/terms');
	await hydrated(page);
	await expect(theme(page)).toHaveAttribute('data-theme', 'dark');
});

test('a change in one tab reaches the other open tab', async ({ context, page }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await page.goto('/');
	const other = await context.newPage();
	await other.emulateMedia({ colorScheme: 'light' });
	await other.goto('/privacy');
	await hydrated(page);
	await hydrated(other);

	await toggle(page).click();
	await expect(theme(other)).toHaveAttribute('data-theme', 'dark');
	await toggle(other).click();
	await expect(theme(page)).toHaveAttribute('data-theme', 'light');
});
