import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/svelte';
import { clear_loops } from 'svelte/internal';
import { writable } from 'svelte/store';
import { afterEach, beforeEach, vi } from 'vitest';

// Provide a default $app/stores mock so components using $page (e.g. SharingMeta) work in tests.
// Individual test files can override this with their own vi.mock('$app/stores', ...).
vi.mock('$app/stores', () => ({
	page: writable({
		url: new URL('http://localhost'),
		params: {},
		status: 200,
		error: null
	}),
	navigating: writable(null),
	updated: { check: () => Promise.resolve(false), subscribe: writable(false).subscribe }
}));

// The client build of $app/navigation patches `history` and needs a running router, so it is
// replaced here. Individual test files can override this with their own vi.mock.
vi.mock('$app/navigation', () => ({
	goto: vi.fn(async () => {}),
	invalidate: vi.fn(async () => {}),
	invalidateAll: vi.fn(async () => {}),
	beforeNavigate: vi.fn(),
	afterNavigate: vi.fn(),
	onNavigate: vi.fn(),
	replaceState: vi.fn(),
	pushState: vi.fn(),
	preloadData: vi.fn(async () => {}),
	preloadCode: vi.fn(async () => {}),
	disableScrollHandling: vi.fn()
}));

// Cleanup after each test
afterEach(() => {
	cleanup();
	// Svelte 4 keeps a module-level rAF-driven task queue (svelte/internal/loop.js)
	// that drives `in:`/`out:` transitions and svelte/motion stores. If a test renders
	// a component with an unfinished transition (e.g. a 400ms `in:fly`) and the test ends
	// before that transition completes, cleanup()'s $destroy() does not necessarily abort
	// the pending loop task. Because svelte/internal/environment.js resolves `raf`/`now`
	// via an unbound, unprefixed `requestAnimationFrame`/`performance.now()` lookup at each
	// call (not a reference captured once), a real timer left over from this file can later
	// fire against a DIFFERENT test file's active requestAnimationFrame (including a
	// vi.useFakeTimers() fake one), which can spin runAllTimersAsync into an infinite loop.
	// Clearing the queue after every test closes the leak at its source.
	clear_loops();
});

function ensureLocalStorageApi() {
	const hasCompleteApi =
		typeof globalThis.localStorage !== 'undefined' &&
		typeof globalThis.localStorage.getItem === 'function' &&
		typeof globalThis.localStorage.setItem === 'function' &&
		typeof globalThis.localStorage.removeItem === 'function' &&
		typeof globalThis.localStorage.clear === 'function';

	if (hasCompleteApi) {
		return;
	}

	let store: Record<string, string> = {};
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem(key: string) {
				return store[key] ?? null;
			},
			setItem(key: string, value: string) {
				store[key] = String(value);
			},
			removeItem(key: string) {
				delete store[key];
			},
			clear() {
				store = {};
			}
		},
		writable: true,
		configurable: true
	});
}

beforeEach(() => {
	ensureLocalStorageApi();
});

// happy-dom's AbortSignal has no `timeout`; Workers, Node and browsers do.
if (typeof AbortSignal.timeout !== 'function') {
	AbortSignal.timeout = (ms: number) => {
		const controller = new AbortController();
		const timer = setTimeout(
			() => controller.abort(new DOMException('The operation timed out', 'TimeoutError')),
			ms
		) as unknown as { unref?: () => void };
		timer.unref?.();
		return controller.signal;
	};
}

// Setup global test utilities
globalThis.ResizeObserver = class ResizeObserver {
	observe() {}
	unobserve() {}
	disconnect() {}
};

// Mock IntersectionObserver
globalThis.IntersectionObserver = class IntersectionObserver {
	constructor() {}
	observe() {}
	unobserve() {}
	disconnect() {}
} as any;

// Mock matchMedia (absent in suites that run in the node environment)
if (typeof window !== 'undefined') Object.defineProperty(window, 'matchMedia', {
	writable: true,
	value: (query: string) => ({
		matches: false,
		media: query,
		onchange: null,
		addListener: () => {},
		removeListener: () => {},
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => true
	})
});
