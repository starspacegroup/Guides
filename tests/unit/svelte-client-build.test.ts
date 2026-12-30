import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it } from 'vitest';
import MountProbe from '../fixtures/MountProbe.svelte';

// The server build of Svelte makes onMount a no-op, so component tests would pass without it.
describe('component tests', () => {
	it('run the client build, where onMount runs', async () => {
		render(MountProbe);
		await tick();
		expect(screen.getByText('mounted')).toBeInTheDocument();
	});
});
