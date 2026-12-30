<script lang="ts">
	import SaveError, { SIGNED_OUT } from '$lib/components/SaveError.svelte';
	import { TRAFFIC_CLASS_LABELS } from '$lib/utils/traffic-class';
	import type { PageData } from './$types';

	export let data: PageData;

	$: summary = data.summary;
	$: traffic = summary.traffic;
	$: total = traffic.daily?.reduce((sum, day) => sum + day.views, 0) ?? '—';
	$: peak = Math.max(1, ...(traffic.daily ?? []).map((day) => day.views));
	$: lists = [
		{
			title: 'Top guides',
			rows: traffic.topContent?.map((c) => [c.title ?? c.contentId, c.views, c.path])
		},
		{ title: 'Pages', rows: traffic.byPath?.map((p) => [p.pathKey, p.views, null]) },
		{ title: 'Referrers', rows: traffic.referrers?.map((r) => [r.referrerHost, r.views, null]) },
		{ title: 'Countries', rows: traffic.countries?.map((c) => [c.country, c.views, null]) },
		{ title: 'Devices', rows: traffic.audience.devices?.map((d) => [d.value, d.views, null]) },
		{ title: 'Browsers', rows: traffic.audience.browsers?.map((d) => [d.value, d.views, null]) },
		{ title: 'Systems', rows: traffic.audience.os?.map((d) => [d.value, d.views, null]) },
		{ title: 'Languages', rows: traffic.audience.languages?.map((d) => [d.value, d.views, null]) }
	];
	$: classes = [
		[TRAFFIC_CLASS_LABELS.human, traffic.classes?.human ?? '—'],
		[TRAFFIC_CLASS_LABELS['likely-bot'], traffic.classes?.likelyBot ?? '—'],
		[TRAFFIC_CLASS_LABELS.bot, traffic.classes?.bot ?? '—']
	];
	$: incomplete =
		[...Object.values(summary.totals), traffic.daily, traffic.classes, summary.usage].includes(
			null
		) || lists.some((list) => !list.rows);

	let token = '';
	let tokenError = '';

	async function manageToken(method: 'POST' | 'DELETE') {
		tokenError = '';
		const response = await fetch('/api/admin/settings/stats-token', { method });
		if (!response.ok) {
			tokenError = response.status === 401 ? SIGNED_OUT : 'That did not work. Try again.';
			return;
		}
		const body = await response.json();
		token = body.secret ?? '';
		data = { ...data, token: body.meta };
	}
</script>

<svelte:head>
	<title>Stats - Admin</title>
</svelte:head>

<h1>Stats</h1>
<p class="hint">
	{total} views by probable people. Days are UTC. No cookies and no addresses are stored.
</p>

{#if incomplete}
	<p role="alert">
		Some numbers could not be loaded{summary.failed?.length
			? `: ${summary.failed.join(', ')}`
			: ''}. A dash means unknown, not zero.
	</p>
{/if}

<nav aria-label="Time window">
	{#each data.windows as days}
		<a
			href={`?window=${days}`}
			aria-current={summary.trafficWindow === days ? 'page' : undefined}
			data-sveltekit-noscroll>{days === 1 ? 'Today' : `${days} days`}</a
		>
	{/each}
</nav>

<dl>
	<div>
		<dt>Members</dt>
		<dd>{summary.totals.users ?? '—'}</dd>
	</div>
	<div>
		<dt>Published guides</dt>
		<dd>{summary.totals.published ?? '—'}</dd>
	</div>
	<div>
		<dt>Drafts</dt>
		<dd>{summary.totals.drafts ?? '—'}</dd>
	</div>
	{#each classes as [label, views]}
		<div>
			<dt>{label}</dt>
			<dd>{views}</dd>
		</div>
	{/each}
	<div>
		<dt>Requests today</dt>
		<dd>{summary.usage?.today ?? '—'}</dd>
	</div>
</dl>

{#if traffic.daily?.length}
	<ol class="bars" aria-label="Views per day">
		{#each traffic.daily as day (day.day)}
			<li title={`${day.day}: ${day.views}`}>
				<span style={`height: ${Math.round((day.views / peak) * 100)}%`}></span>
				<em class="sr-only">{day.day}: {day.views} views</em>
			</li>
		{/each}
	</ol>
	<details>
		<summary>Daily values</summary>
		<table>
			<thead>
				<tr><th scope="col">Day (UTC)</th><th scope="col" class="number">Views</th></tr>
			</thead>
			<tbody>
				{#each traffic.daily as day (day.day)}
					<tr><td>{day.day}</td><td class="number">{day.views}</td></tr>
				{/each}
			</tbody>
		</table>
	</details>
{:else if traffic.daily}
	<p>No views recorded yet.</p>
{/if}

<div class="grid">
	{#each lists as list}
		{#if !list.rows}
			<section>
				<h2>{list.title}</h2>
				<p class="hint">—</p>
			</section>
		{:else if list.rows.length}
			<section>
				<h2>{list.title}</h2>
				<table>
					<tbody>
						{#each list.rows.slice(0, 10) as [name, views, path]}
							<tr>
								<td>
									{#if path}<a href={String(path)}>{name}</a>{:else}{name}{/if}
								</td>
								<td class="number">{views}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</section>
		{/if}
	{/each}
</div>

{#if data.isOwner}
	<section>
		<h2>Stats token</h2>
		<p class="hint">
			Lets an external dashboard read these numbers at <code>/api/stats/summary</code>.
		</p>
		{#if data.tokenUnavailable}
			<p role="alert">The token could not be read. Reload to try again.</p>
		{/if}
		{#if data.token}
			<p>Active token starts with <code>{data.token.prefix}</code>.</p>
		{/if}
		{#if token}
			<p>Copy it now. It is not shown again: <code>{token}</code></p>
		{/if}
		{#if tokenError}
			<p role="alert"><SaveError message={tokenError} /></p>
		{/if}
		{#if !data.tokenUnavailable}
			<button type="button" on:click={() => manageToken('POST')}>
				{data.token ? 'Replace token' : 'Create token'}
			</button>
		{/if}
		{#if data.token}
			<button type="button" on:click={() => manageToken('DELETE')}>Revoke</button>
		{/if}
	</section>
{/if}

<style>
	.hint,
	dt {
		color: var(--color-text-secondary);
	}

	nav {
		display: flex;
		gap: var(--spacing-md);
		margin: var(--spacing-md) 0;
	}

	nav a[aria-current='page'] {
		font-weight: 700;
		text-decoration: underline;
	}

	dl,
	.grid {
		display: grid;
		gap: var(--spacing-md);
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
	}

	.grid {
		grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
	}

	dl > div,
	section {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		padding: var(--spacing-md);
		color: var(--color-text);
		min-width: 0;
	}

	dd {
		margin: 0;
		font-size: 1.5rem;
		font-weight: 700;
	}

	.bars {
		display: flex;
		align-items: flex-end;
		gap: 2px;
		height: 8rem;
		padding: 0;
		margin: var(--spacing-md) 0;
		list-style: none;
	}

	.bars li {
		flex: 1;
		display: flex;
		align-items: flex-end;
		height: 100%;
	}

	.bars span {
		width: 100%;
		min-height: 2px;
		background: var(--color-primary);
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}

	td {
		padding: var(--spacing-sm) 0;
		border-bottom: 1px solid var(--color-border);
		overflow-wrap: anywhere;
	}

	.number {
		text-align: right;
		padding-left: var(--spacing-md);
	}

	button {
		padding: var(--spacing-sm) var(--spacing-md);
		background: var(--color-background);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
	}

	code {
		overflow-wrap: anywhere;
	}
</style>
