---
title: Sign In as a User Without Losing Control
excerpt: Support needs to see what a user sees. Allow it only downward in rank, keep the real person in server state, check them on every request and show that it is on.
difficulty: advanced
tags: Auth, Admin, Security
---

## Rule

An admin who signs in as a user never gains power by it, stays identified as themselves on the server, and can see at all times that they are doing it.

## Why

"Sign in as" answers a support question in a minute. Built carelessly it is also the fastest way from a low admin account to the owner account, and it leaves a log that blames the user for what an admin did.

## Must

- Require the permission to manage users. Refuse yourself, the owner, and anyone at your own rank or above.
- Refuse to start a second impersonation from inside one.
- Give the session the target's permissions, limited to those the real actor also holds.
- Store the real actor in the session record on the server. Nothing in a request can set it.
- Read the real actor from the database again on every request and apply the same rule. If it fails, end the session.
- Start and stop with POST requests. Retire the actor's own session on start, and delete the impersonation session on stop.
- Record start, stop and refused attempts in the audit log. Record changes made meanwhile under the real actor, with the user they acted as.
- Show a banner with a stop button on every page.

## Pattern

```ts
export function canImpersonate(actor: Actor, target: Target): boolean {
	if (actor.impersonating) return false;
	if (!can(actor, 'users-manage')) return false;
	if (actor.id === target.id || target.role === 'owner') return false;
	return rank(actor.role) > rank(target.role);
}
```

```ts
// In the request hook, when the session names a real actor.
const actor = await loadActor(db, session.data.impersonatorId);
if (!actor || !canImpersonate(actor, locals.user)) {
	await endSession(session);
}
```

## Should

- Give the impersonation session a short life, such as one day.
- Keep masked personal data masked. An impersonated user has no permission to reveal it.
- Tell the user, or show them in their account, when an admin signed in as them.
- Write the rule as a pure function and test it with generated roles.

## Gotchas

- A cookie that holds the actor's id can be edited. Keep only the opaque session token in the cookie.
- Demoting an admin must end their impersonation on the next click, not at the next sign-in.
- A stop route that builds the actor session from the old cookie restores old permissions. Build it from the current row.

## Validation checklist

- No pair of roles lets an actor reach a peer, a superior or the owner.
- Demote the actor during a session. The next request signs them out.
- A change made while impersonating names the real actor in the log.
- The old session cookie does not work after stop.
