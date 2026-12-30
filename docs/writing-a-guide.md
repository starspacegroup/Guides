# Writing or fixing a guide

Guides that ship with the site are Markdown files:

```
content/guides/<section>/<NN>-<guide-slug>.md
```

## Fix a small mistake

Edit the file on GitHub with the pencil button and open a pull request. No setup is needed.
Say in the pull request that a maintainer must copy the fix into the live guide (see
[After the merge](#after-the-merge)).

## Write a new guide

Add a file. `NN` sets the order in the section. Start with this:

```
---
title: Never Cache a Failure
excerpt: One or two sentences for the index card, 300 characters at most.
difficulty: intermediate
tags: Caching, Reliability
---

## Rule
```

`difficulty` is `beginner`, `intermediate` or `advanced`. `read_time` and `description`
are optional.

Follow the shape of the other guides: Rule, Why, Must, Pattern, Should, Gotchas,
Validation checklist. Write what you saw happen. Short sentences help every reader.

The sections are the folders in `content/guides/`. A new section also needs a
`defineGuideSection()` entry in `src/lib/cms/registry.ts`.

## Check it

```bash
bun scripts/build-guide-seed.ts --check
```

The page renderer has three limits:

- Start body sections at `##`. The page prints the title, and the outline lists `##` and `###`.
- Lists do not nest.
- A literal backslash-n in a code sample turns into a line break, so the check rejects it.

## Put it in the database

A guide appears on the site only after it is in a migration:

```bash
bun scripts/build-guide-seed.ts seed_my_guide   # writes migrations/NNNN_seed_my_guide.sql
bun run db:migrate:local
```

Include the new migration in your pull request. If another one took the same number first,
delete yours, update your branch and run the command again. Never edit a generated migration.

## Correct a guide that is already seeded

Changing the file does not change the row. Write a migration for the guides you changed:

```bash
bun scripts/build-guide-seed.ts --update fix_my_guide cloudflare/my-guide
```

It replaces the body only where the row still holds the seeded text, so an edit made in the
CMS stays.

## After the merge

A maintainer runs `bun run db:migrate` to publish. A seeded guide is then a normal CMS page.
A later change to the Markdown file does not reach a database that has the guide, so a
maintainer copies a fix into `/admin/cms`.
