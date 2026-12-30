/**
 * Screenshot the main screens of the built site, headless, at 390 and 1440 px in light and dark.
 * Fails on a page error, a console error, a failed load or horizontal overflow.
 *
 *   bun run shots
 *
 * The build runs in `wrangler pages dev` on port 4255 with a throwaway D1 and KV, seeded by the
 * migrations plus one owner and a session, so the admin screens are covered too. Nothing here
 * touches the developer's local data or anything remote. Images land in .llm-outputs/shots/.
 */
import { execFileSync, spawn } from 'node:child_process';
import { webcrypto as crypto } from 'node:crypto';
import { mkdirSync, openSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const PORT = 4255;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'shots-only-session-secret';
const out = join(process.cwd(), '.llm-outputs', 'shots');
const state = join(out, 'state');

const WIDTHS = [390, 768, 1440, 1920, 2560];
// The blocks that must use the whole width in the full-width layout.
const SHELLS =
	'.landing, .cms-list-page, .cms-item-page, .settings, .profile-container, .footer-container, ' +
	'.admin-content > div';
const PUBLIC = [
	'/',
	'/testing',
	'/testing/vitest-traps',
	'/cloudflare/preview-builds-must-not-migrate-production',
	'/user-interface',
	'/user-interface/theme-toggle-action-icons',
	'/privacy',
	'/terms',
	'/settings',
	'/auth/login'
];
const ADMIN = [
	'/admin',
	'/admin/cms',
	'/admin/cms/testing',
	'/admin/users',
	'/admin/stats',
	'/admin/audit',
	'/admin/redirects',
	'/profile'
];

/** Fails when something else holds the port. It is never stopped from here. */
function assertPortFree() {
	return new Promise((resolve, reject) => {
		const probe = createServer()
			.once('error', () =>
				reject(new Error(`port ${PORT} is in use; stop that server yourself, then run again`))
			)
			.listen(PORT, '127.0.0.1', () => probe.close(resolve));
	});
}

const wrangler = (...args) =>
	execFileSync('bunx', ['wrangler', ...args, '--local', '--persist-to', state], {
		stdio: ['ignore', 'pipe', 'inherit'],
		env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }
	});

const base64Url = (bytes) => Buffer.from(bytes).toString('base64url');

/** An owner with a live session, and the cookie for it (the format of src/lib/utils/session.ts). */
async function seedOwner() {
	const token = base64Url(crypto.getRandomValues(new Uint8Array(32)));
	const id = base64Url(await crypto.subtle.digest('SHA-256', Buffer.from(token)));
	const expires = new Date(Date.now() + 3_600_000).toISOString();
	wrangler(
		'd1',
		'execute',
		'guides-db',
		'--command',
		`INSERT INTO users (id, email, name, github_login, is_admin) VALUES ('1', 'owner@example.com', 'Sample Owner', 'sample-owner', 1);
		INSERT INTO sessions (id, user_id, expires_at) VALUES ('${id}', '1', '${expires}');`
	);
	const payload = base64Url(Buffer.from(JSON.stringify({ token })));
	const key = await crypto.subtle.importKey(
		'raw',
		Buffer.from(SECRET),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const signature = await crypto.subtle.sign('HMAC', key, Buffer.from(payload));
	return `${payload}.${base64Url(signature)}`;
}

async function waitForServer(server) {
	for (let attempt = 0; attempt < 120; attempt++) {
		if (server.exitCode !== null) break;
		try {
			await fetch(BASE, { signal: AbortSignal.timeout(2000) });
			return;
		} catch {
			await new Promise((resolve) => setTimeout(resolve, 500));
		}
	}
	throw new Error(`the server did not start; see ${join(out, 'server.log')}`);
}

async function capture(browser, session) {
	const problems = [];
	let count = 0;
	for (const width of WIDTHS) {
		for (const colorScheme of ['light', 'dark']) {
			for (const [paths, signedIn] of [
				[PUBLIC, false],
				[ADMIN, true]
			]) {
				const context = await browser.newContext({
					viewport: { width, height: width === 390 ? 844 : 900 },
					colorScheme,
					reducedMotion: 'reduce'
				});
				// Below 1025px the new layout moves nothing, so those widths answer yes and must
				// look as before. Above it, `SHOTS_LAYOUT=declined` photographs the old layout.
				const answer = process.env.SHOTS_LAYOUT ?? 'accepted';
				await context.addInitScript((value) => {
					localStorage.setItem(
						'interface-changes',
						JSON.stringify({ preference: 'ask', answers: { 'full-width-desktop': value } })
					);
				}, answer);
				if (signedIn) {
					await context.addCookies([{ name: 'session', value: session, url: BASE }]);
				}
				for (const path of paths) {
					const page = await context.newPage();
					const label = `${path} ${width} ${colorScheme}`;
					page.on('pageerror', (error) => problems.push(`${label}: ${error.message}`));
					page.on('console', (message) => {
						if (message.type() === 'error') {
							problems.push(`${label}: ${message.text()} ${message.location().url}`);
						}
					});
					const response = await page.goto(BASE + path);
					if (!response?.ok()) problems.push(`${label}: HTTP ${response?.status()}`);
					// A redirect would photograph some other screen under this name.
					if (new URL(page.url()).pathname !== path) {
						problems.push(`${label}: ended on ${new URL(page.url()).pathname}`);
					}
					await page.waitForSelector('html[data-app-hydrated="true"]', { timeout: 15_000 });
					await page.waitForLoadState('networkidle');
					await page.evaluate(() => document.fonts.ready);
					const overflow = await page.evaluate(
						() => document.documentElement.scrollWidth - document.documentElement.clientWidth
					);
					if (overflow > 0) problems.push(`${label}: scrolls sideways by ${overflow}px`);
					if (width > 1024 && answer === 'accepted') {
						const narrow = await page.evaluate((selector) => {
							return [...document.querySelectorAll(selector)]
								.map((node) => {
									// Against the room inside the parent's padding.
									const parent = node.parentElement;
									const style = getComputedStyle(parent);
									const room =
										parent.clientWidth -
										parseFloat(style.paddingLeft) -
										parseFloat(style.paddingRight);
									return [node.className, node.getBoundingClientRect().width / room];
								})
								.filter(([, share]) => share < 0.95)
								.map(([name, share]) => `${name} fills ${Math.round(share * 100)}%`);
						}, SHELLS);
						for (const problem of narrow) problems.push(`${label}: ${problem}`);
						const cut = await page.evaluate(() =>
							[...document.querySelectorAll('main :has(> table)')]
								.filter((node) => node.scrollWidth > node.clientWidth)
								.map((node) => `${node.className} hides ${node.scrollWidth - node.clientWidth}px`)
						);
						for (const problem of cut) problems.push(`${label}: ${problem}`);
					}
					const name = `${path.slice(1).replaceAll('/', '_') || 'home'}-${width}-${colorScheme}`;
					await page.screenshot({ path: join(out, `${name}.png`) });
					await page.screenshot({ path: join(out, `${name}-full.png`), fullPage: true });
					count++;
					await page.close();
				}
				await context.close();
			}
		}
	}
	// Before anyone answers, the question must cover no control.
	// The narrowest desktops are the tight ones.
	for (const width of [1025, 1100, 1280, ...WIDTHS.filter((value) => value > 1024)]) {
		const context = await browser.newContext({ viewport: { width, height: 900 } });
		await context.addCookies([{ name: 'session', value: session, url: BASE }]);
		const page = await context.newPage();
		for (const path of [...PUBLIC, ...ADMIN, '/chat']) {
			await page.goto(BASE + path);
			await page.waitForSelector('.layout-notice summary', { timeout: 15_000 });
			const covered = await page.evaluate(() => {
				const notice = document.querySelector('.layout-notice summary').getBoundingClientRect();
				return [...document.querySelectorAll('a, button, input, textarea, select')]
					.filter((node) => !node.closest('.layout-notice'))
					.filter((node) => {
						const box = node.getBoundingClientRect();
						return (
							box.width > 0 &&
							box.left < notice.right &&
							box.right > notice.left &&
							box.top < notice.bottom &&
							box.bottom > notice.top
						);
					})
					.map((node) => node.textContent.trim() || node.getAttribute('aria-label') || node.tagName);
			});
			for (const name of covered) problems.push(`${path} ${width}: the notice covers ${name}`);
			const outside = await page.evaluate(
				() =>
					document.querySelector('.layout-notice').getBoundingClientRect().bottom >
					document.querySelector('nav').getBoundingClientRect().bottom
			);
			if (outside) problems.push(`${path} ${width}: the notice hangs below the top bar`);
			await page.click('.layout-notice summary');
			const panel = await page.locator('.layout-notice .panel').boundingBox();
			await page.screenshot({
				path: join(out, `notice-${path.slice(1).replaceAll('/', '_') || 'home'}-${width}.png`)
			});
			if (!panel || panel.x < 0 || panel.x + panel.width > width) {
				problems.push(`${path} ${width}: the opened notice leaves the screen`);
			}
		}
		await context.close();
	}
	return { problems, count };
}

await assertPortFree();
rmSync(out, { recursive: true, force: true });
mkdirSync(state, { recursive: true });
wrangler('d1', 'migrations', 'apply', 'guides-db');
const session = await seedOwner();

const log = openSync(join(out, 'server.log'), 'w');
// Its own process group, so stopping it by that id also stops the workers it starts.
const server = spawn(
	'bunx',
	[
		'wrangler',
		'pages',
		'dev',
		'.svelte-kit/cloudflare',
		'--ip',
		'127.0.0.1',
		'--port',
		String(PORT),
		'--persist-to',
		state,
		'--binding',
		`SESSION_SECRET=${SECRET}`,
		'--binding',
		'GITHUB_OWNER_ID=1'
	],
	{
		detached: true,
		stdio: ['ignore', log, log],
		env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }
	}
);
const stop = () => {
	try {
		process.kill(-server.pid, 'SIGTERM');
	} catch {
		// already gone
	}
};
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => (stop(), process.exit(1)));

let browser;
try {
	await waitForServer(server);
	browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
	const { problems, count } = await capture(browser, session);
	if (problems.length) {
		console.error(problems.join('\n'));
		console.error(`shots: ${problems.length} problem(s) over ${count} screens`);
		process.exitCode = 1;
	} else {
		console.log(`shots: ${count} screens clean, images in .llm-outputs/shots/`);
	}
} finally {
	await browser?.close();
	stop();
}
