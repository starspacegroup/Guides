# Changing the code

The site is SvelteKit 2 and Svelte 4 in TypeScript, on Cloudflare Pages with D1 and KV.
[AGENTS.md](../AGENTS.md) has the folder map and the full command list. It is useful for
people too.

## Before you start

Look for a guide on the site that covers your change, and follow its Must list. The list of
all guides is at https://guides.starspace.group/llms.txt.

For a large change, open an issue first, so no work is wasted.

## How to work

- Write a failing test first, then the code.
- Run one test file with `bunx vitest run tests/unit/cms-service.test.ts`.
- A rule that must always hold, such as a limit or a permission, also gets a property test.

## Rules that surprise people

- Use `bun`, never npm. The dev server port is 4255.
- Never edit a file in `migrations/`. Add the next number. See [migrations/README.md](../migrations/README.md).
- Never write a colour value in a component. Use the `var(--color-*)` properties from
  `src/app.css`, in both light and dark.
- Do not add a package when a small amount of code does the job.
- Code runs on Workers: Web APIs only, no file system.
- Put scratch files in `.llm-outputs/`.

## Screens

- Design for a phone first. Touch targets are at least 44 by 44 pixels.
- Every control works with a keyboard and has a name that a screen reader can say.
- Text meets WCAG AA contrast.
