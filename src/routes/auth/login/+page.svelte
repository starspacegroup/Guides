<script lang="ts">
	import { page } from '$app/stores';
	import { onMount } from 'svelte';
	import SharingMeta from '$lib/components/SharingMeta.svelte';
	import ProviderLinks from '../ProviderLinks.svelte';
	import type { PageData } from './$types';

	export let data: PageData;

	let error = '';

	// Map error codes to user-friendly messages
	const errorMessages: Record<string, string> = {
		oauth_failed: 'Authentication failed. Please try again.',
		no_code: 'No authorization code received from the provider.',
		not_configured: 'OAuth is not configured. Please contact support.',
		token_exchange_failed: 'Failed to exchange authorization code. Please try again.',
		no_access_token: 'Failed to obtain access token.',
		user_fetch_failed: 'Failed to fetch user information.',
		unauthorized: 'You must be logged in to access that page.'
	};

	onMount(() => {
		// Check for error in URL query parameters
		const errorCode = $page.url.searchParams.get('error');
		if (errorCode) {
			error = errorMessages[errorCode] || 'An unexpected error occurred. Please try again.';

			// Clear the error from URL without reloading (cleaner UX)
			const url = new URL(window.location.href);
			url.searchParams.delete('error');
			window.history.replaceState({}, '', url);
		}
	});
</script>

<SharingMeta title="Sign In" description="Sign in to your Guides account" />

<div class="auth-page">
	<div class="auth-container">
		<div class="auth-header">
			<h1>Welcome Back</h1>
			<p>Sign in to your account</p>
		</div>

		{#if error}
			<div class="error-message" role="alert">{error}</div>
		{/if}

		<ProviderLinks providers={data.configuredProviders} />

		<div class="auth-footer">
			<p>Don't have an account? <a href="/auth/signup">Sign up</a></p>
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

	.error-message {
		padding: var(--spacing-sm) var(--spacing-md);
		background: rgba(239, 68, 68, 0.1);
		border: 1px solid var(--color-error);
		border-radius: var(--radius-md);
		color: var(--color-error);
		font-size: 0.875rem;
		margin-bottom: var(--spacing-md);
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
