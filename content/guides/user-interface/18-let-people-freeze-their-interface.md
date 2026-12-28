---
title: Let People Freeze Their Interface
excerpt: Controls that move by themselves cost people the habits they built. Let them keep the layout they know, for good or change by change, while fixes still arrive.
difficulty: intermediate
tags: Updates, User Control, Layout
---

## Rule

An update does not move, rename, remove or restyle controls without a good reason and without the person's permission.

## Why

People do not read a screen they use every day. They reach for the button where it was yesterday. When an update moves it, they are slower, they press the wrong thing, and they did not agree to any of it.

## Must

- Offer three choices in settings: take changes, ask me for each change, or keep my layout. Make "ask me" the default.
- Name each change that moves things. Give it an id, a plain reason, and a before and after.
- Keep the old layout available beside the new one.
- Freeze the interface, not the build. Fixes, security patches and data changes still arrive.
- When a change must be forced, say what moved and why, the first time the person meets it.
- Never record a change as accepted when the person did not accept it.

## Pattern

```ts
type Preference = 'take' | 'ask' | 'keep';
type Answer = 'accepted' | 'declined';

export function useNewLayout(
	preference: Preference,
	answer: Answer | undefined,
	forced: boolean
): boolean {
	if (forced) return true;
	if (answer) return answer === 'accepted';
	return preference === 'take';
}
```

An answer for one change wins over the general setting, so a person can keep their layout and still accept the one change they want.

## Should

- Let people change their answer later.
- Show a change once. Do not ask again on each visit.
- Treat the removal of an old layout as a forced change.
- Count the cost. Each old layout is code to keep, so make fewer moves.

## Gotchas

- "We think it is better" is not a reason to force a change. Security, law, or a service that no longer exists can be.
- A restyle that moves nothing can still hide a control. Contrast and size changes count.
- A feature flag that only the team can set does not give the person a choice.

## Validation checklist

- With "keep my layout" set, ship a change that moves a button. The button stays.
- Accept that one change. Only that change appears.
- A forced change shows its reason once.
