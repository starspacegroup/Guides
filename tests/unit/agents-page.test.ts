import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { RULE, SKILL, SKILL_INSTALL } from '../../src/lib/agents/snippets';
import Page from '../../src/routes/agents/+page.svelte';
import { GET as skill } from '../../src/routes/skill.md/+server';

describe('/agents', () => {
	it('shows the line to copy, and copies it', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal('navigator', { clipboard: { writeText } });
		render(Page);
		await fireEvent.click(screen.getByRole('button', { name: 'Copy the line' }));
		await tick();
		expect(writeText).toHaveBeenCalledWith(RULE);
		expect(screen.getByText('Copied')).toBeInTheDocument();
	});

	it('serves the skill file that the install command downloads', async () => {
		const res = await skill({} as any);
		expect(res.headers.get('content-type')).toContain('text/markdown');
		expect(await res.text()).toBe(SKILL);
		expect(SKILL).toMatch(/^---\nname: guides\ndescription: .+\n---\n/);
		expect(SKILL_INSTALL).toContain('/skill.md');
	});
});
