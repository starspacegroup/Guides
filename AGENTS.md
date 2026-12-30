# AGENTS.md

Guidance for AI coding agents working in this repository. This is the canonical rules file; CLAUDE.md and .github/copilot-instructions.md point here. How to set up, check and send work is in [CONTRIBUTING.md](CONTRIBUTING.md), for agents and people alike.

## What this project is

**Guides** is a section-based guide CMS powering **guides.starspace.group** for the \*Space Discord community. Sections (e.g. `user-interface`, `cloudflare`) are CMS content types; guide pages are content items within them, published at URLs like `/user-interface/theme-toggles`. Built with SvelteKit 2 / Svelte 4 (TypeScript), deployed to **Cloudflare Pages** with D1, and KV bindings. Derived from the NebulaKit starter template (see Related projects).

Runtime/tooling: **bun** (not npm/yarn/pnpm). Dev server is pinned to **port 4255**.

## Commands

```bash
bun install                  # install dependencies
bun run dev                  # dev server at http://localhost:4255 (pinned port, 127.0.0.1 only)
bun run build                # production build (vite build)
bun run preview              # preview build on port 4255
bun run check                # svelte-kit sync + svelte-check (type checking)
bun run check:watch          # type checking in watch mode
```

Tests (Vitest unit/integration, Playwright e2e):

```bash
bun run test                 # vitest run (src/**/*.test.ts + tests/, excludes tests/e2e)
bun run test:watch           # vitest watch mode
bun run test:coverage        # vitest with v8 coverage
bun run test:ui              # vitest UI
bun run test:e2e             # playwright test (starts/reuses dev server on 4255)
bun run test:e2e:ui          # playwright UI mode
bun run test:e2e:headed      # playwright headed
bun run test:all             # unit + e2e
bun run shots                # build, then screenshot main screens (390/1440, light/dark); fails on errors or sideways scroll

# Single test file:
bunx vitest run tests/unit/cms-service.test.ts
bunx playwright test tests/e2e/app.test.ts
```

Validation and database:

```bash
bun run validate:contrast    # WCAG contrast check of theme variables (scripts/validate-theme-contrast.cjs)
bun run validate:all         # check + test + validate:contrast
bun run db:migrate:local     # apply pending D1 migrations locally (always run this first)
bun run check:dafny          # verify dafny/ and compare with the committed JS (dafny 4.11.0)
bun run db:migrate           # apply pending migrations to remote/production D1 (guides-db)
bun run db:migrate:list      # show applied/pending migration status
bun run db:migrate:preview   # apply pending migrations to the preview D1 (guides-db-preview)
bun run check:migrations     # fail on an edited, missing or duplicate-numbered migration vs origin/main
bun run deploy               # build + bunx wrangler pages deploy .svelte-kit/cloudflare
```

There is no lint/format script; Prettier (with prettier-plugin-svelte) is configured via `.prettierrc` — use `bunx prettier --write <files>` directly if needed.

## Hard rules

- **bun, not npm.** All scripts and package operations go through bun (`bun run …`, `bun install`, `bunx …`).
- **Port 4255 is pinned** in `package.json` (dev/preview, `127.0.0.1` with `--strictPort`, so a busy port fails instead of moving) and `playwright.config.ts` (baseURL + webServer). Do not change it or start servers on other ports. When working interactively on a local workstation, assume `bun run dev` is already running on 4255 — check it before starting another instance.
- **D1 migrations are immutable once applied** (treat anything committed to `main` as applied — D1 tracks them in a `d1_migrations` table). NEVER edit, delete, reorder, or renumber an existing file in `migrations/`. Schema changes go in a NEW file with the next sequence number (`NNNN_description.sql`, see `migrations/` for the highest number), using `ALTER TABLE` rather than recreating tables. Test with `bun run db:migrate:local` before `bun run db:migrate`. Full rules in `migrations/README.md`.
- **This is a Cloudflare Pages project, not Workers.** Never run `wrangler deploy` (it will fail); use `bun run deploy` / `bunx wrangler pages deploy .svelte-kit/cloudflare`.
- **Never hardcode colors.** All colors must use CSS custom properties (`var(--color-*)`) defined in `src/app.css`, with both light and dark theme values; text/background pairs must meet WCAG AA (validated by `bun run validate:contrast`).
- **TDD is mandatory.** Write failing tests before implementation. `vite.config.ts` and CI enforce 95% thresholds for lines, functions, branches, and statements. Run `bun run test:coverage` before finishing a task.
- **Minimal external dependencies.** Build in-house (editors, UI components, validation, auth glue) rather than adding npm packages; prefer Cloudflare-native services (D1, KV, R2, Turnstile, Queues). Target the Workers runtime: Web APIs only, no Node-specific APIs or filesystem access.
- **Scratch files go in `.llm-outputs/`** (gitignored). Do not create logs/temp files in tracked directories.

## Architecture

### Routing (src/routes/)

- `/[contentType]` — public section listing; `/[contentType]/[slug]` — published guide page. Both load through `+page.server.ts` querying D1.
- `/admin` — admin dashboard; `/admin/cms` manages sections (content types); `/admin/cms/[type]` lists items in a section; `/admin/cms/[type]/[item]` is the guide editor (rich text / Markdown via `src/lib/components/RichTextEditor.svelte`). Also `/admin/users`, `/admin/ai-keys`, `/admin/auth-keys`. Admin gating lives in `src/routes/admin/+layout.server.ts`.
- `/api/cms/*` — CRUD for content types, items, tags, reorder, and uploads. `/api/admin/*` — users, ai-keys, auth-keys, settings. `/api/auth/*` — custom GitHub and Discord OAuth flows (init + callback), logout, connections. `/api/chat/*` — AI chat streaming/voice endpoints backing `/chat`.
- `/setup` and `/reset` — first-run setup and reset flows.

### CMS content model

Content types are **defined in code** in `src/lib/cms/registry.ts` (`ContentTypeDefinition` in `src/lib/cms/types.ts`: fields, purpose `guide_section` vs `general`, submission policy, visibility) and **synced to D1** by `syncContentTypes()` in `src/lib/services/cms.ts` — the DB rows in `content_types` mirror the registry. Content items live in `content_items` with per-type field data stored as JSON; tags via `content_tags` / `content_item_tags`. Guide sections sort items by `sort_order`; other types by their configured default sort. Parsing/slug helpers are in `src/lib/cms/utils.ts`.

### Seeded guides

Guides that ship with the site are Markdown files at `content/guides/<section>/<NN>-<slug>.md`. `bun scripts/build-guide-seed.ts <name>` turns the ones no migration has seeded yet into the next migration (`--check` only validates). Parsing and SQL generation are in `src/lib/cms/guideSeed.ts`. Never hand-edit a generated seed migration, and never write guide bodies as SQL strings. A new section is a `defineGuideSection()` entry in the registry plus a folder of Markdown. [docs/writing-a-guide.md](docs/writing-a-guide.md) has the format and the renderer limits.

### D1 access pattern

There is no ORM. Cloudflare bindings are reached via `platform.env` (typed in `src/app.d.ts`): `platform.env.DB` (D1) and `platform.env.KV`. Service functions in `src/lib/services/` and `src/lib/utils/db.ts` take a `D1Database` as their first parameter and use **parameterized queries** (`db.prepare(...).bind(...)`) — never string concatenation. Bindings and the `guides-db` database are configured in `wrangler.toml` (`migrations_dir = "./migrations"`).

Tables (from `migrations/`): `users`, `sessions`, `oauth_accounts`, `chat_messages`, `section_contributors`, `guide_revisions`, `content_types`, `content_items`, `content_tags`, `content_item_tags`.

### Auth

Custom cookie-session auth, not a framework flow (`@auth/sveltekit` is installed but the live path is hand-rolled): `src/hooks.server.ts` verifies the signed `session` cookie, resolves its hashed D1 session, and loads `event.locals.user`; missing or invalid auth dependencies fail closed, and only a bad signature or a missing session row deletes the cookie. Shared OAuth transaction and callback orchestration lives in `src/lib/server/oauth-flow.ts`, with provider routes under `src/routes/api/auth/`. Client IDs/secrets come from environment bindings or owner-managed KV configuration. `GITHUB_OWNER_ID` (or `github_owner_id` in KV, written by `/setup`) designates the owner, by numeric GitHub id only: a user name never grants ownership. Discord login follows the shared identity policy in `docs/DISCORD_LOGIN.md` (verified-only email matching, `@discord.local` placeholders, avatar from Discord's CDN only, `users.email_verified_at` / `last_login_at`); the pure rules are `src/lib/utils/discord-identity.ts`, applied by `src/lib/server/discord-profile.ts`.

### Testing layout

Vitest (happy-dom, globals, setup in `tests/setup.ts`) picks up `src/**/*.test.ts` and `tests/**` except `tests/e2e/`, which is Playwright-only. Unit tests live in `tests/unit/` and alongside sources; fixtures in `tests/fixtures/`. Playwright boots (or reuses) the dev server on 4255. Component tests run Svelte's client build (`resolve.conditions` under Vitest), so `onMount` runs; find controls by role and name. `scripts/shots.mjs` serves the build with `wrangler pages dev` and a throwaway D1, and needs port 4255 free.

## Related projects

This repo lives in a workspace of independent git repos:

- [../NebulaKit/AGENTS.md](../NebulaKit/AGENTS.md) — NebulaKit, the starter template this project derives from
- [../nabu/CLAUDE.md](../nabu/CLAUDE.md) — nabu, sibling NebulaKit-derived app
- [../sortalizer/AGENTS.md](../sortalizer/AGENTS.md) — sortalizer, sibling NebulaKit-derived app
- [../CLAUDE.md](../CLAUDE.md) — workspace map with the full project list

## Security, stats and history (ported from NebulaKit)

- `src/hooks.server.ts` runs, outermost first: security headers, usage meter, canonical host, cross-site write guard, admin redirects (404 only), Markdown negotiation, audit log, auth, page-view counts.
- An open page takes a new deploy by itself (`src/lib/updates/`, `UpdateWatcher.svelte`; rules in dirac `docs/in-app-updates.md`). Mark unsaved state that no field shows with `data-unsaved`. The API must accept the previous build, and migrations add before they remove.
- Stored OAuth client secrets and AI keys are sealed (`src/lib/server/secret-store.ts`). Read them only through `readRecordWithSecret` or `getAuthProviderCredentials`. Set `ENCRYPTION_KEY` (base64 of 32 bytes) as a secret; without it saving a secret is refused with a 503, and values stored earlier in plain text still read. Code older than this cannot read sealed values.
- Guards: call `requireAdmin` or `requireOwner` (`src/lib/server/auth-guards.ts`) first in every admin load, form action and API handler. The layout guard does not cover `__data.json`. `tests/unit/admin-load-guards.test.ts` fails for an admin page without one.
- A failed admin load throws (`src/lib/server/admin-load.ts`) or returns a flag the page shows. It never returns an empty list.
- Public pages return only the fields named in `src/lib/server/public-content.ts`.
- The role gate and the rate limiter are proved in `dafny/` and compiled to `src/lib/server/generated/` (never edit those). After a change to a `.dfy` file run `node scripts/build-dafny.mjs`; `--check` only verifies and compares.
- A new admin write route needs a rule in `AUDIT_RULES` (`src/lib/server/audit.ts`).
- Stats are daily counters with no cookies or addresses: `/admin/stats`, and `/api/stats/summary` with the owner-issued token. Old rows are pruned when the stats page is opened.
- Rate limits live in `src/lib/server/request-limit.ts`.
- Optional variables: `SECURITY_CONTACT` (serves `/.well-known/security.txt`), `REDIRECT_ALLOWED_HOSTS`.
- Guide history: `/admin/cms/[type]/[item]/history`. Renaming a published guide adds a 301 redirect.
