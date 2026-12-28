---
title: Update an Open App Without Losing Work
excerpt: A new deploy does not reach a page that is already open. Take it at a safe moment, never over unsaved work, and never by sending a write twice.
difficulty: intermediate
tags: Deploys, Updates, Reliability
---

## Rule

Every app that stays open takes a new version by itself, at a moment that already changes the screen. It never does so while someone has unsaved work.

## Why

An open page keeps running the build it was loaded from. It can run for days. It then calls a newer API, or asks for a script that the deploy removed, and fails in a way that nobody can explain.

A forced reload is not the answer. It throws away a half-written post, an upload or a call.

## Must

- Know which build the running client has, and ask for the latest one on return, on reconnect and on a slow timer.
- Reload only on the next page change, or when the person comes back after 30 seconds or more away.
- Hold the update for unsaved fields, open dialogs, forms being sent, uploads and playing media.
- With unsaved work, show "A new version is ready" with a button, and ask before the button throws anything away.
- Retry reads after a restart. Never send a write again by itself.
- Make the new API accept the previous build. Add to the database first and remove later.

## Pattern

```ts
type Moment = 'route' | 'visible';

export function shouldReload(state: {
	ready: boolean;
	held: boolean;
	hiddenMs: number;
	moment: Moment;
}): boolean {
	if (!state.ready || state.held) return false;
	return state.moment === 'route' || state.hiddenMs >= 30_000;
}
```

Keep this decision pure and test it with random inputs. It must never say yes without a new build, or over unsaved work.

## Should

- With SvelteKit, set the build name to the commit and use `updated.check()`.
- Use the alert style the app already has. Do not add a second banner system.
- On a server or a daemon, wait until it has no work before the restart. Give up loudly after a limit.
- Build and type-check before anything that runs is touched.

## Gotchas

- State that lives only in memory, such as a drag order or a canvas, is invisible to field checks. Declare it.
- A guard that throws an error cannot say that a reload is safe. Count it as unsaved.
- A missing script after a deploy can loop. Reload once, then wait.

## Validation checklist

- Open the app, ship a change, and watch the page take it.
- Repeat with text typed into a form. The page must stay, and must offer the update.
- An open page from the previous build can still save.
