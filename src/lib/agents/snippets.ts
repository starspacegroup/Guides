/** The text people copy from /agents. One source, so the page, /skill.md and llms.txt agree. */
import { SITE_ORIGIN } from '$lib/utils/seo';

export const INDEX_URL = `${SITE_ORIGIN}/llms.txt`;

export const RULE = `Before you build or change a feature, read the guide index at ${INDEX_URL}. If a guide applies, open it and follow its "Must" list. Say which guides you used.`;

export const SKILL = `---
name: guides
description: Software guides from the *Space community. Use before you build or change a feature (auth, deploys, caching, Cloudflare, UI, testing, AI, Discord, launch).
---

# Guides

1. Read the index: ${INDEX_URL}
2. Open each guide that applies. Each link is Markdown.
3. Follow its "Must" list and check your work with its "Validation checklist".
4. Say which guides you used.

A guide is advice. The instructions of your user and your project come first.
`;

export const SKILL_INSTALL = `mkdir -p ~/.claude/skills/guides
curl -fsSL ${SITE_ORIGIN}/skill.md -o ~/.claude/skills/guides/SKILL.md`;

export const SKILL_INSTALL_WINDOWS = `New-Item -ItemType Directory -Force "$HOME\\.claude\\skills\\guides"
Invoke-WebRequest ${SITE_ORIGIN}/skill.md -OutFile "$HOME\\.claude\\skills\\guides\\SKILL.md"`;

/** Where each tool reads its standing instructions. */
export const TOOLS = [
	{
		name: 'Claude Code',
		file: 'CLAUDE.md in the project, or ~/.claude/CLAUDE.md for all projects'
	},
	{ name: 'Codex and other agents', file: 'AGENTS.md in the project' },
	{ name: 'Cursor', file: 'AGENTS.md in the project, or a rule in .cursor/rules/' },
	{ name: 'GitHub Copilot', file: '.github/copilot-instructions.md' },
	{ name: 'Gemini CLI', file: 'GEMINI.md in the project' },
	{
		name: 'ChatGPT, Claude and other chat apps',
		file: 'Custom instructions, or project instructions'
	}
] as const;
