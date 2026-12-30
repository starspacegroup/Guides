<script lang="ts">
	import {
		INTERFACE_CHANGES,
		interfaceChoices,
		useNewLayout,
		type InterfaceChange,
		type Preference
	} from '$lib/stores/interfaceChanges';

	export let changes: readonly InterfaceChange[] = INTERFACE_CHANGES;
	export let choices = interfaceChoices;

	const options: { value: Preference; label: string; detail: string }[] = [
		{ value: 'take', label: 'Take changes', detail: 'New layouts appear when they are released.' },
		{
			value: 'ask',
			label: 'Ask me for each change',
			detail: 'Nothing moves until you say yes to that change.'
		},
		{ value: 'keep', label: 'Keep my layout', detail: 'Controls stay where they are.' }
	];
</script>

<section class="interface-settings" id="interface-changes" aria-labelledby="interface-heading">
	<h2 id="interface-heading">Layout changes</h2>
	<p>Fixes and new content always arrive. This is only about controls that move.</p>

	<fieldset data-no-guard>
		<legend>When a release moves controls</legend>
		{#each options as option}
			<label>
				<input
					type="radio"
					name="interface-preference"
					value={option.value}
					checked={$choices.preference === option.value}
					on:change={() => choices.setPreference(option.value)}
				/>
				<span><strong>{option.label}</strong> {option.detail}</span>
			</label>
		{/each}
	</fieldset>
	<p class="note">Saved in this browser only.</p>

	{#each changes as change (change.id)}
		{@const applied = useNewLayout($choices.preference, $choices.answers[change.id], change.forced)}
		<article>
			<p>{change.reason}</p>
			<dl>
				<dt>Before</dt>
				<dd>{change.before}</dd>
				<dt>After</dt>
				<dd>{change.after}</dd>
			</dl>
			<p><strong>You see the {applied ? 'new' : 'old'} layout.</strong></p>
			{#if change.forced}
				<p>This change applies to everyone, so it cannot be declined.</p>
			{:else}
				<button type="button" on:click={() => choices.answer(change.id, 'accepted')}>
					Use the new layout
				</button>
				<button type="button" on:click={() => choices.answer(change.id, 'declined')}>
					Keep the old layout
				</button>
			{/if}
		</article>
	{:else}
		<p>No layout changes are waiting.</p>
	{/each}
</section>

<style>
	.interface-settings {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--spacing-md);
	}

	h2 {
		font-size: 1.5rem;
	}

	fieldset {
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		padding: var(--spacing-md);
		display: grid;
		gap: var(--spacing-sm);
	}

	label {
		display: flex;
		gap: var(--spacing-sm);
		align-items: baseline;
	}

	.note,
	dt {
		color: var(--color-text-secondary);
	}

	article {
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		padding: var(--spacing-md);
	}

	button {
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		padding: var(--spacing-xs) var(--spacing-md);
		color: var(--color-text);
	}
</style>
