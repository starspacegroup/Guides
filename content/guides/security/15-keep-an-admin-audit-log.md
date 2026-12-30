---
title: Keep an Audit Log of Admin Changes
excerpt: Answer "who deleted that?" without guessing. Record each successful change in one place, never the secret values, and never fail the request because of the log.
difficulty: intermediate
tags: Admin, Security, Privacy
---

## Rule

Every successful change from the admin area or the API writes one bounded row that says who did what, and holds no secrets.

## Why

The question arrives after the damage: who turned that on, who removed that account. Without a log the answer is a guess. A careless log is its own leak, because request bodies hold keys and passwords.

## Must

- Record changes only, and only those that succeeded. No page views and no reads.
- Hook the log in one shared place, so a new route does not depend on someone remembering it.
- Record that a key or setting changed, never its value. Build the detail from a list of allowed fields, and also redact by key name: `token`, `secret`, `password`, `code`, `key`, `cookie`, `signature`.
- Cap the size of each row.
- Never let a failed log write fail the request. Log the failure.
- Store the actor and the target as copies of their id and name, not as foreign keys, so the row outlives a deleted account.
- Limit who can read the log. It shows what every admin did.
- Delete rows after a stated time, by something that really runs: a scheduled job, or a prune when the log is opened.

## Pattern

```ts
const SECRET_KEY = /token|secret|pass(word)?|code|key|cookie|signature|credential|hash/i;
const ID_KEY = /(Id|_id)$/; // keyId names a secret; it is not the secret

export function scrub(detail: Record<string, unknown>) {
	return Object.fromEntries(
		Object.entries(detail).map(([name, value]) => [
			name,
			SECRET_KEY.test(name) && !ID_KEY.test(name) ? '[redacted]' : value
		])
	);
}
```

A real scrubber also walks nested values.

## Should

- Filter by actor and by action.
- Name actions as `area.verb`, such as `user.delete`.
- Record refused attempts for powerful actions.
- State the retention time on the screen and in the privacy policy.

## Gotchas

- Account merges and other changes that happen outside an admin screen are easy to miss.
- A form action can fail and still answer with a success status. Check the result, not only the status.
- A retention rule with no scheduled job keeps everything.

## Validation checklist

- Change a key. The row says that it changed and does not hold it.
- Break the log table. The change still succeeds.
- Delete a user. Their rows still name them.
- A person without the role cannot open the log.
