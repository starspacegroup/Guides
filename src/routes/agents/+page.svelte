<script lang="ts">
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import {
		INDEX_URL,
		RULE,
		SKILL,
		SKILL_INSTALL,
		SKILL_INSTALL_WINDOWS,
		TOOLS
	} from '$lib/agents/snippets';
	import CopyBlock from './CopyBlock.svelte';
</script>

<SharingMeta
	title="Use these guides with your AI"
	description="Make any AI assistant or coding agent read these guides before it builds. Copy one line."
/>

<div class="agents">
	<header>
		<h1>Use these guides with your AI</h1>
		<p>
			Any assistant or coding agent can read this library before it builds something for you. Most
			people need step 1 only.
		</p>
	</header>

	<section aria-labelledby="step-1">
		<h2 id="step-1">1. Copy this line</h2>
		<CopyBlock text={RULE} label="the line" />
		<h3>Paste it where your tool reads its instructions</h3>
		<dl>
			{#each TOOLS as tool}
				<div>
					<dt>{tool.name}</dt>
					<dd>{tool.file}</dd>
				</div>
			{/each}
		</dl>
		<p>A chat app must have web access turned on.</p>
	</section>

	<section aria-labelledby="step-2">
		<h2 id="step-2">2. Check that it works</h2>
		<p>Start a new chat or session, and ask:</p>
		<CopyBlock
			text="What do the guides say about caching a failed lookup? Name the guide you read."
			label="the question"
		/>
		<p>
			A working setup names <a href="/reliability/never-cache-a-failure">Never Cache a Failure</a>.
		</p>
	</section>

	<section aria-labelledby="skill">
		<h2 id="skill">Optional: install it as a Claude Code skill</h2>
		<p>The skill loads only when a task needs it.</p>
		<h3>macOS and Linux</h3>
		<CopyBlock text={SKILL_INSTALL} label="the commands" />
		<h3>Windows PowerShell</h3>
		<CopyBlock text={SKILL_INSTALL_WINDOWS} label="the commands" />
		<details>
			<summary>See the skill file, or save it by hand</summary>
			<CopyBlock text={SKILL} label="the skill" />
		</details>
	</section>

	<section aria-labelledby="no-web">
		<h2 id="no-web">No web access, or your own program</h2>
		<ul>
			<li><a href="/llms.txt">{INDEX_URL}</a> lists every guide with a one-line summary.</li>
			<li>
				Add <code>.md</code> to a guide address to get it as plain Markdown. Paste that into any chat.
			</li>
			<li>No key or sign-in is needed.</li>
		</ul>
	</section>
</div>

<style>
	.agents {
		display: grid;
		gap: var(--spacing-xl);
		max-width: 52rem;
		margin: 0 auto;
		padding: var(--spacing-lg) var(--spacing-md);
	}
	section,
	header {
		display: grid;
		gap: var(--spacing-md);
		min-width: 0;
	}
	h1,
	h2,
	h3,
	p,
	ul,
	dl,
	dd {
		margin: 0;
	}
	h1 {
		font-size: 2rem;
	}
	h2 {
		font-size: 1.4rem;
	}
	h3 {
		font-size: 1rem;
	}
	ul {
		padding-left: 1.25rem;
	}
	dl div {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.25rem;
		padding: var(--spacing-sm) 0;
		border-bottom: 1px solid var(--color-border);
	}
	dt {
		font-weight: 600;
	}
	dd {
		color: var(--color-text-secondary);
		overflow-wrap: anywhere;
	}
	summary {
		cursor: pointer;
		min-height: 2.75rem;
	}
	@media (min-width: 640px) {
		dl div {
			grid-template-columns: 16rem minmax(0, 1fr);
		}
	}
</style>
