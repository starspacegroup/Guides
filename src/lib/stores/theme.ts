import { derived, writable } from 'svelte/store';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const canUseBrowserApis =
	typeof window !== 'undefined' &&
	typeof window.matchMedia === 'function';

const STORAGE_KEY = 'theme-preference';

/** A missing or unknown value means "system". */
function asPreference(value: unknown): ThemePreference {
	return value === 'light' || value === 'dark' ? value : 'system';
}

// Storage can throw on read or write (blocked cookies, private mode, full quota).
function readStored(): ThemePreference {
	try {
		return asPreference(localStorage.getItem(STORAGE_KEY));
	} catch {
		return 'system';
	}
}

function writeStored(value: ThemePreference): void {
	try {
		localStorage.setItem(STORAGE_KEY, value);
	} catch {
		// The choice still applies to this page.
	}
}

// Get system theme preference
function getSystemTheme(): ResolvedTheme {
	if (canUseBrowserApis && window.matchMedia('(prefers-color-scheme: dark)').matches) {
		return 'dark';
	}
	return 'light';
}

// Store for user's theme preference (light, dark, or system)
export const themePreference = writable<ThemePreference>(canUseBrowserApis ? readStored() : 'system');

// Store for system theme (light or dark)
export const systemTheme = writable<ResolvedTheme>(getSystemTheme());

// Derived store for the actual theme to apply
export const resolvedTheme = derived(
	[themePreference, systemTheme],
	([$themePreference, $systemTheme]) => {
		if ($themePreference === 'system') {
			return $systemTheme;
		}
		return $themePreference as ResolvedTheme;
	}
);

// Subscribe to preference changes and update localStorage
if (canUseBrowserApis) {
	themePreference.subscribe(writeStored);

	// Another tab changed the choice. A null key means storage was cleared.
	window.addEventListener('storage', (event) => {
		if (event.key === STORAGE_KEY || event.key === null) {
			themePreference.set(asPreference(event.newValue));
		}
	});

	// Listen for system theme changes
	const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
	const handleChange = (e: MediaQueryListEvent) => {
		systemTheme.set(e.matches ? 'dark' : 'light');
	};
	mediaQuery.addEventListener('change', handleChange);
}

// Legacy export for backward compatibility
export const themeStore = resolvedTheme;
