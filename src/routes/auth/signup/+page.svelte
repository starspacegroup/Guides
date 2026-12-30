<script lang="ts">
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import ProviderLinks from '../ProviderLinks.svelte';
	import type { PageData } from './$types';

	export let data: PageData;
</script>

<SharingMeta title="Sign Up" description="Create your Guides account" />

<div class="auth-page">
	<div class="auth-container">
		<div class="auth-header">
			<h1>Create Account</h1>
			<p>Your first sign-in creates your account.</p>
		</div>

		<ProviderLinks providers={data.configuredProviders} />

		<div class="auth-footer">
			<p>Already have an account? <a href="/auth/login">Sign in</a></p>
		</div>
	</div>
</div>

<style>
	.auth-page {
		min-height: calc(100vh - 64px);
		min-height: calc(100svh - 64px);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--spacing-lg);
	}

	.auth-container {
		width: 100%;
		max-width: 400px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: var(--spacing-xl);
	}

	.auth-header {
		text-align: center;
		margin-bottom: var(--spacing-xl);
	}

	.auth-header h1 {
		margin-bottom: var(--spacing-xs);
		font-size: 1.875rem;
	}

	.auth-header p {
		color: var(--color-text-secondary);
	}

	.auth-footer {
		margin-top: var(--spacing-lg);
		text-align: center;
		font-size: 0.875rem;
		color: var(--color-text-secondary);
	}

	.auth-footer a {
		color: var(--color-primary);
		font-weight: 500;
	}
</style>
