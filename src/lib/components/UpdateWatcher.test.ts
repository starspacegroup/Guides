import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import UpdateWatcher from './UpdateWatcher.svelte';

const kit = vi.hoisted(() => ({
	isNew: false,
	navigate: null as null | ((n: unknown) => void)
}));
// Tests resolve Svelte's server build, where onMount never runs. Use the browser one here.
vi.mock('svelte', async () => ({
	...(await vi.importActual<object>('../../../node_modules/svelte/src/runtime/index.js'))
}));
vi.mock('$app/navigation', () => ({
	beforeNavigate: (fn: (n: unknown) => void) => (kit.navigate = fn)
}));
vi.mock('$app/stores', () => ({
	updated: {
		check: async () => kit.isNew,
		subscribe: (fn: (v: boolean) => void) => {
			fn(kit.isNew);
			return () => {};
		}
	}
}));

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = '';
	kit.isNew = false;
});

const navigation = () => ({
	type: 'link',
	willUnload: false,
	from: { url: new URL('https://app.test/a') },
	to: { url: new URL('https://app.test/b') },
	cancel: vi.fn()
});

describe('UpdateWatcher', () => {
	it('offers a new build it finds, and loads the next page in full', async () => {
		vi.useFakeTimers();
		const load = vi.fn();
		const reload = vi.fn();
		const view = render(UpdateWatcher, { props: { intervalMs: 1000, load, reload } });
		expect(view.queryByText('A new version is ready.')).toBeNull();

		kit.isNew = true;
		await vi.advanceTimersByTimeAsync(1000);
		expect(view.getByText('A new version is ready.')).toBeTruthy();

		const nav = navigation();
		kit.navigate!(nav);
		expect(nav.cancel).toHaveBeenCalled();
		expect(load).toHaveBeenCalledWith('https://app.test/b');

		await fireEvent.click(view.getByRole('button', { name: 'Update now' }));
		await vi.advanceTimersByTimeAsync(0);
		expect(reload).toHaveBeenCalled();
	});

	it('asks before it throws unsaved work away', async () => {
		vi.useFakeTimers();
		const dirty = document.createElement('div');
		dirty.dataset.unsaved = 'true';
		document.body.appendChild(dirty);
		const reload = vi.fn();
		kit.isNew = true;
		const view = render(UpdateWatcher, { props: { reload } });
		await tick();

		const click = async (name: string) => {
			await fireEvent.click(view.getByRole('button', { name }));
			await vi.advanceTimersByTimeAsync(0);
		};
		await click('Update now');
		await click('Keep my work');
		expect(reload).not.toHaveBeenCalled();
		await click('Update now');
		await click('Update anyway');
		expect(reload).toHaveBeenCalled();
	});

	it('reloads once when a script of this build will not load', () => {
		sessionStorage.clear();
		const reload = vi.fn();
		render(UpdateWatcher, { props: { reload } });
		window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
		window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
		expect(reload).toHaveBeenCalledTimes(1);
	});
});
