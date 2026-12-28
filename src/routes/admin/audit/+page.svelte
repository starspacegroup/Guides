<script lang="ts">
	import type { PageData } from './$types';

	export let data: PageData;

	const when = (at: string) => new Date(at).toLocaleString();
</script>

<svelte:head>
	<title>Audit log - Admin</title>
</svelte:head>

<h1>Audit log</h1>
<p class="hint">Changes made by admins. Kept for {data.retentionDays} days.</p>

<form method="GET">
	<label>
		Action
		<select name="action" value={data.action}>
			<option value="">All</option>
			{#each data.actions as action}
				<option value={action}>{action}</option>
			{/each}
		</select>
	</label>
	<button type="submit">Filter</button>
</form>

{#if data.rows.length === 0}
	<p>No changes recorded yet.</p>
{:else}
	<div class="scroll">
		<table>
			<thead>
				<tr><th>When</th><th>Who</th><th>What</th><th>Target</th><th>Detail</th></tr>
			</thead>
			<tbody>
				{#each data.rows as row (row.id)}
					<tr>
						<td>{when(row.at)}</td>
						<td>{row.actor}</td>
						<td>{row.summary}</td>
						<td>{row.targetId ?? row.targetType ?? ''}</td>
						<td><code>{row.detail ? JSON.stringify(row.detail) : ''}</code></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<style>
	.hint {
		color: var(--color-text-secondary);
	}

	form {
		display: flex;
		gap: var(--spacing-md);
		align-items: end;
		margin: var(--spacing-md) 0;
	}

	select,
	button {
		margin-left: var(--spacing-sm);
		padding: var(--spacing-sm);
		background: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
	}

	.scroll {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		color: var(--color-text);
	}

	th,
	td {
		text-align: left;
		padding: var(--spacing-sm);
		border-bottom: 1px solid var(--color-border);
		vertical-align: top;
	}

	code {
		word-break: break-all;
	}
</style>
