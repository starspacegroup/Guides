import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import fc from 'fast-check';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LayoutChangeNotice from '../../src/lib/components/LayoutChangeNotice.svelte';
import {
	FULL_WIDTH,
	createInterfaceChoices,
	useNewLayout,
	type Answer,
	type Preference
} from '../../src/lib/stores/interfaceChanges';

const wideScreen = (matches: boolean) =>
	vi.stubGlobal('matchMedia', () => ({
		matches,
		addEventListener: () => {},
		removeEventListener: () => {}
	}));

beforeEach(() => localStorage.clear());
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe('the script in app.html', () => {
	const script = [
		...readFileSync('src/app.html', 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)
	][0][1];

	it('applies the wide layout exactly when useNewLayout does', () => {
		fc.assert(
			fc.property(
				fc.constantFrom<Preference>('take', 'ask', 'keep'),
				fc.constantFrom<Answer | undefined>('accepted', 'declined', undefined),
				(preference, answer) => {
					localStorage.setItem(
						'interface-changes',
						JSON.stringify({ preference, answers: answer ? { [FULL_WIDTH]: answer } : {} })
					);
					document.documentElement.removeAttribute('data-layout');
					new Function(script)();
					expect(document.documentElement.getAttribute('data-layout') === 'wide').toBe(
						useNewLayout(preference, answer, false)
					);
				}
			)
		);
	});

	it.each(['{', 'null', ''])('keeps the old layout with stored value %j', (bad) => {
		localStorage.setItem('interface-changes', bad);
		document.documentElement.removeAttribute('data-layout');
		new Function(script)();
		expect(document.documentElement.hasAttribute('data-layout')).toBe(false);
	});
});

describe('LayoutChangeNotice', () => {
	const notice = () => screen.queryByRole('complementary', { name: /layout change/i });

	it('asks on a wide screen, and stops once the person answers', async () => {
		wideScreen(true);
		const choices = createInterfaceChoices();
		render(LayoutChangeNotice, { props: { choices } });
		await tick();
		await fireEvent.click(screen.getByRole('button', { name: 'Keep this one' }));
		await tick();
		expect(get(choices).answers).toEqual({ [FULL_WIDTH]: 'declined' });
		expect(notice()).toBeNull();
	});

	it('records a yes', async () => {
		wideScreen(true);
		const choices = createInterfaceChoices();
		render(LayoutChangeNotice, { props: { choices } });
		await tick();
		await fireEvent.click(screen.getByRole('button', { name: 'Use the new layout' }));
		expect(get(choices).answers).toEqual({ [FULL_WIDTH]: 'accepted' });
	});

	it('does not ask where the change moves nothing', async () => {
		wideScreen(false);
		render(LayoutChangeNotice, { props: { choices: createInterfaceChoices() } });
		await tick();
		expect(notice()).toBeNull();
	});

	it.each<Preference>(['take', 'keep'])('does not ask a person who chose "%s"', async (choice) => {
		wideScreen(true);
		const choices = createInterfaceChoices();
		choices.setPreference(choice);
		render(LayoutChangeNotice, { props: { choices } });
		await tick();
		expect(notice()).toBeNull();
	});
});
