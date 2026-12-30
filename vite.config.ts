import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [sveltekit()],
	// Component tests must run Svelte's client build, or onMount never runs.
	resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
	server: {
		// Allow the dev Cloudflare tunnel (dev-guides-<hash>.starspace.group) through
		// Vite's dev-server host check; without this the tunnel 403s at the origin.
		allowedHosts: ['.starspace.group']
	},
	test: {
		name: 'guides',
		include: ['src/**/*.{test,spec}.{js,ts}', 'tests/**/*.{test,spec}.{js,ts}'],
		exclude: ['node_modules', '.claude/**', 'tests/e2e/**'],
		environment: 'happy-dom',
		globals: true,
		setupFiles: ['./tests/setup.ts'],
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json', 'html', 'lcov'],
			exclude: [
				'node_modules/',
				'.claude/',
				'tests/',
				'*.config.{js,ts}',
				'**/*.d.ts',
				'**/*.test.{js,ts}',
				'**/*.spec.{js,ts}',
				'.svelte-kit/',
				'build/',
				'scripts/',
				// Svelte components contain UI logic that's hard to unit test branches
				// These are tested via E2E tests for user interaction flows
				'**/*.svelte',
				// Page route type files that just define load types
				'src/routes/**/+page.ts'
				// SvelteKit-generated route wrappers are type-only glue.
			],
			thresholds: {
				lines: 95,
				functions: 95,
				branches: 95,
				statements: 95
			}
		},
		poolOptions: {
			threads: {
				singleThread: true
			}
		},
		unstubGlobals: true,
		teardownTimeout: 5000
	}
});
