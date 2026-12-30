---
title: Give Every App a Contributor Guide
excerpt: Anyone who wants to help, a person or an AI agent, should find one starting page, follow short guides by task, and know how to check their work before they send it.
difficulty: beginner
tags: Contributing, Documentation, AI
---

## Rule

Every app has a short set of guides for contributors. One page is the start. It sends each reader to the guide for their task, and it serves people and AI agents alike.

## Why

A person with an hour to spare gives up when setup is a puzzle. An agent does not give up. It guesses, and its guesses look finished: the wrong package manager, an edited migration, a test that was never run.

Both need the same facts. Two separate sets of instructions drift apart, and then one of them is wrong.

## Must

- Put a `CONTRIBUTING.md` at the top of the repository, and link it from the README.
- Start it with a list of tasks, so a reader picks a path and skips the rest.
- Say what a contributor needs, then give setup commands that work on a fresh clone with no private keys.
- Name the checks to run before sending work, and make them the same checks that CI runs.
- Say what happens after: who reviews, what merging does, and what only a maintainer can do.
- Say where to report a bug, and how to report a security problem without publishing it.
- Keep one `AGENTS.md` for AI agents. Other tool files hold a pointer to it, never a copy.
- Hold the same bar for people and agents: the person who sends the work has read it and run the checks.
- Test the docs. A check fails when a named command or a linked file no longer exists.

## Pattern

```text
README.md          what this is, and a link to CONTRIBUTING.md
CONTRIBUTING.md    the start: pick a task, set up, check, send
docs/<task>.md     one short guide per kind of task
AGENTS.md          rules and traps for AI agents
CLAUDE.md and the like    one paragraph that points to AGENTS.md
```

A small test keeps the set honest:

```ts
for (const [, script] of doc.matchAll(/bun run ([a-z:]+)/g)) {
	expect(packageJson.scripts).toHaveProperty(script);
}
```

## Should

- Write for someone who has never seen the project. Use short sentences and real commands.
- Keep each guide to one screen or two. Link to detail instead of repeating it.
- Offer a path that needs no setup, such as editing one text file in the browser.
- Add a pull request template with the checks as a list.
- Link the guide from the app itself, so users can find the way in.

## Gotchas

- Setup steps rot first, because maintainers never run them again. Run them on a fresh clone.
- A step that needs a secret, a paid account or a maintainer's database stops an outsider. Say so, or remove the need.
- A state the project has not decided, such as a missing license, is worth one honest line.
- A long instruction file that repeats another one will contradict it within weeks.

## Validation checklist

- A new person can go from a fresh clone to passing checks with only these pages.
- A fresh agent session, given the repository, finds the rules before it edits.
- The test for commands and links passes in CI.
- No rule is written in two places.
