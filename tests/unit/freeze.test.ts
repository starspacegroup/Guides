import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import fc from 'fast-check';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InterfaceSettings from '../../src/lib/components/InterfaceSettings.svelte';
import {
	INTERFACE_CHANGES,
	createInterfaceChoices,
	useNewLayout,
	type Answer,
	type Preference
} from '../../src/lib/stores/interfaceChanges';

const preference = fc.constantFrom<Preference>('take', 'ask', 'keep');
const answer = fc.constantFrom<Answer | undefined>('accepted', 'declined', undefined);

describe('useNewLayout', () => {
	it('always applies a forced change', () => {
		fc.assert(fc.property(preference, answer, (p, a) => useNewLayout(p, a, true)));
	});

	it('lets an answer for one change win over the general setting', () => {
		fc.assert(
			fc.property(preference, fc.constantFrom<Answer>('accepted', 'declined'), (p, a) => {
				expect(useNewLayout(p, a, false)).toBe(a === 'accepted');
			})
		);
	});

	it('without an answer, moves nothing unless the person takes changes', () => {
		fc.assert(
			fc.property(preference, (p) => {
				expect(useNewLayout(p, undefined, false)).toBe(p === 'take');
			})
		);
	});
});

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('stored choices', () => {
	it('starts at "ask", remembers the choice and each answer', () => {
		const choices = createInterfaceChoices();
		expect(get(choices).preference).toBe('ask');
		choices.setPreference('keep');
		choices.answer('x', 'accepted');
		expect(get(createInterfaceChoices())).toEqual({
			preference: 'keep',
			answers: { x: 'accepted' }
		});
	});

	it('survives bad or blocked storage', () => {
		for (const bad of ['{', 'null', '{"preference":"never","answers":{"x":"maybe"}}']) {
			localStorage.setItem('interface-changes', bad);
			expect(get(createInterfaceChoices())).toEqual({ preference: 'ask', answers: {} });
		}
		vi.stubGlobal('localStorage', {
			getItem: () => {
				throw new Error('blocked');
			},
			setItem: () => {
				throw new Error('blocked');
			}
		});
		const choices = createInterfaceChoices();
		expect(() => choices.setPreference('take')).not.toThrow();
		expect(get(choices).preference).toBe('take');
		vi.unstubAllGlobals();
	});

	it('gives every registered change an id, a reason, and a before and after', () => {
		for (const change of INTERFACE_CHANGES) {
			expect(change.id && change.reason && change.before && change.after).toBeTruthy();
		}
		expect(new Set(INTERFACE_CHANGES.map((c) => c.id)).size).toBe(INTERFACE_CHANGES.length);
	});
});

describe('InterfaceSettings', () => {
	const change = {
		id: 'moved-save',
		reason: 'Room for a new field.',
		before: 'Save was at the top.',
		after: 'Save is at the bottom.',
		forced: false
	};

	it('offers the three choices, with "ask me" selected', () => {
		render(InterfaceSettings, { props: { changes: [] } });
		expect((screen.getByLabelText(/ask me for each change/i) as HTMLInputElement).checked).toBe(
			true
		);
		expect(screen.getByLabelText(/take changes/i)).toBeTruthy();
		expect(screen.getByLabelText(/keep my layout/i)).toBeTruthy();
		expect(screen.getByText('No layout changes are waiting.')).toBeTruthy();
	});

	it('shows a change with before and after, and records only what the person answers', async () => {
		const choices = createInterfaceChoices();
		const view = render(InterfaceSettings, { props: { changes: [change], choices } });
		expect(view.container.textContent).toContain('Save was at the top.');
		expect(view.container.textContent).toContain('Save is at the bottom.');
		await fireEvent.click(screen.getByLabelText(/take changes/i));
		expect(get(choices).answers).toEqual({});
		await fireEvent.click(screen.getByRole('button', { name: 'Keep the old layout' }));
		await tick();
		expect(get(choices).answers).toEqual({ 'moved-save': 'declined' });
		await fireEvent.click(screen.getByRole('button', { name: 'Use the new layout' }));
		expect(get(choices).answers).toEqual({ 'moved-save': 'accepted' });
	});

	it('says why a forced change cannot be declined', () => {
		render(InterfaceSettings, { props: { changes: [{ ...change, forced: true }] } });
		expect(screen.queryByRole('button', { name: 'Keep the old layout' })).toBeNull();
		expect(screen.getByText(/applies to everyone/i)).toBeTruthy();
	});
});
