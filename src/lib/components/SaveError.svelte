<script lang="ts" context="module">
	export const SIGNED_OUT = 'Your sign-in ended, so nothing was saved.';
</script>

<script lang="ts">
	export let message: string;
</script>

{message}
{#if message === SIGNED_OUT}
	<!-- A new tab, so what was typed here stays. -->
	<a href="/auth/login" target="_blank" rel="noopener">Sign in in a new tab</a>, then try again.
{/if}
