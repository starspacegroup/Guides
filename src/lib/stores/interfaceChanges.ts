/**
 * Changes that move, rename, remove or restyle controls, and what each person chose about them.
 * See the guide "Let People Freeze Their Interface". Keep the old layout beside the new one, and
 * read `useNewLayout` where the two differ.
 */
import { writable } from 'svelte/store';

export type Preference = 'take' | 'ask' | 'keep';
export type Answer = 'accepted' | 'declined';

export interface InterfaceChange {
	id: string;
	reason: string;
	before: string;
	after: string;
	/** Security, law or a service that no longer exists. "Better" is not a reason. */
	forced: boolean;
}

/** Empty until a release moves a control. */
export const INTERFACE_CHANGES: readonly InterfaceChange[] = [];

export function useNewLayout(
	preference: Preference,
	answer: Answer | undefined,
	forced: boolean
): boolean {
	if (forced) return true;
	if (answer) return answer === 'accepted';
	return preference === 'take';
}

export interface Choices {
	preference: Preference;
	answers: Record<string, Answer>;
}

const KEY = 'interface-changes';

function load(): Choices {
	try {
		const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null');
		const preference = stored?.preference;
		return {
			preference: preference === 'take' || preference === 'keep' ? preference : 'ask',
			answers: Object.fromEntries(
				Object.entries(stored?.answers ?? {}).filter(
					([, answer]) => answer === 'accepted' || answer === 'declined'
				)
			) as Record<string, Answer>
		};
	} catch {
		return { preference: 'ask', answers: {} };
	}
}

export function createInterfaceChoices() {
	let value = load();
	const store = writable<Choices>(value);

	function save(next: Choices) {
		value = next;
		store.set(next);
		try {
			localStorage.setItem(KEY, JSON.stringify(next));
		} catch {
			// The choice still applies to this page.
		}
	}

	return {
		subscribe: store.subscribe,
		setPreference: (preference: Preference) => save({ ...value, preference }),
		answer: (id: string, answer: Answer) =>
			save({ ...value, answers: { ...value.answers, [id]: answer } })
	};
}

export const interfaceChoices = createInterfaceChoices();
