<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData, PageData } from './$types';

	export let data: PageData;
	export let form: ActionData;

	const text = (fields: Record<string, unknown>) =>
		typeof fields.body === 'string' ? fields.body : JSON.stringify(fields, null, 2);
</script>

<svelte:head>
	<title>History: {data.item.title} - Admin</title>
</svelte:head>

<div class="history">
	<a href={`/admin/cms/${data.type.slug}/${data.item.id}`}>Back to the editor</a>
	<h1>History: {data.item.title}</h1>

	<div role="status" aria-live="polite">
		{#if form?.message}<p>{form.message}</p>{/if}
		{#if form?.problem}<p role="alert">{form.problem}</p>{/if}
	</div>

	{#if data.revisions.length === 0}
		<p>No earlier versions yet. One is saved each time this guide changes.</p>
	{:else}
		<ol>
			{#each data.revisions as revision (revision.id)}
				<li>
					<p>
						<strong>Version {revision.number}</strong>: {revision.snapshot.title}
						<span class="meta">
							replaced {new Date(`${revision.createdAt.replace(' ', 'T')}Z`).toLocaleString()}
							{#if revision.editor}by {revision.editor}{/if}
							{#if revision.summary}({revision.summary}){/if}
						</span>
					</p>
					<details>
						<summary>Show the text</summary>
						<pre>{text(revision.snapshot.fields)}</pre>
					</details>
					<form method="POST" action="?/restore" use:enhance>
						<input type="hidden" name="revision" value={revision.id} />
						<button type="submit">Restore version {revision.number}</button>
					</form>
				</li>
			{/each}
		</ol>
	{/if}
</div>

<style>
	.history {
		padding: var(--spacing-md);
		color: var(--color-text);
	}

	ol {
		list-style: none;
		padding: 0;
	}

	li {
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		padding: var(--spacing-md);
		margin-bottom: var(--spacing-md);
	}

	.meta {
		color: var(--color-text-secondary);
	}

	pre {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		max-height: 24rem;
		overflow: auto;
	}

	button {
		margin-top: var(--spacing-sm);
		padding: var(--spacing-sm) var(--spacing-md);
		background: var(--color-background);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
	}
</style>
