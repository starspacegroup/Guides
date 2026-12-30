# Contributing to Guides

Help is welcome from people and from AI agents. Pick your task and follow that page.

| I want to... | Go to |
| --- | --- |
| Fix a mistake in a guide, or write a new one | [docs/writing-a-guide.md](docs/writing-a-guide.md) |
| Change how the site works | [docs/changing-the-code.md](docs/changing-the-code.md) |
| Report a bug or ask for something | [open an issue](https://github.com/starspacegroup/Guides/issues) |
| Report a security problem | [Security problems](#security-problems) |
| Work here as an AI agent | [AGENTS.md](AGENTS.md), then the page above for your task |

## Set up

You need [Bun](https://bun.sh) and Git. You do not need a Cloudflare account or any key.

```bash
git clone https://github.com/starspacegroup/Guides.git
cd Guides
bun install
bun run db:migrate:local   # builds a local database with all the guides
bun run dev                # http://localhost:4255
```

Public pages work with no further setup. Sign-in needs your own OAuth app: copy
`.dev.vars.example` to `.dev.vars` and fill in the values.

## Check your work

Run these before you send a change. CI runs all of them. Tests need Node 22.13 or newer.

```bash
bun run check:bindings     # Cloudflare ids in wrangler.toml
bun run check:migrations   # nothing on origin/main was edited
bun run check              # types
bun run test:coverage      # tests, 95% floor
bun run validate:contrast  # theme colours
bun run build              # production build
bun run test:e2e           # browser tests (uses the local database and port 4255)
bun run shots              # screenshots at two widths and both themes; needs port 4255 free
bun run check:dafny        # proofs; needs Dafny 4.11 (only CI needs it if you left dafny/ alone)
```

The browser commands need `bunx playwright install chromium` once.

## Send it

1. Fork the repository and make a branch.
2. Make one change for each pull request. Say what it does and why.
3. Open the pull request against `main`, and fill in the checklist.

A maintainer reviews it. **A merge to `main` deploys to the live site.** Database changes
reach the live site only when a maintainer applies them.

If an AI tool helped, that is fine. You read the result, ran the checks, and you answer for it.

## Security problems

Do not put the details in a public issue or pull request. Open an issue that says only
"I have a security report", and a maintainer will give you a private way to send it.

## License

This repository has no license file yet. If you need to reuse the code or the text, ask in
an issue first.
