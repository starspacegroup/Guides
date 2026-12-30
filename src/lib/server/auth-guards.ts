import { error } from '@sveltejs/kit';
import { AccessCore } from './generated/access-core.js';

/**
 * The one gate for every admin page, form action and API route. The rule is proved in
 * dafny/Access.dfy and compiled to ./generated; this file only turns its answer into an error.
 * A layout guard is not enough: `/admin/<page>/__data.json` can skip it, so call these in each load.
 */
const core = AccessCore.__default;

export type AuthenticatedUser = NonNullable<App.Locals['user']>;

const MESSAGES: Record<number, string> = {
	[core.Unauthorized]: 'Authentication required',
	[core.Forbidden]: 'Administrator access required'
};

function enforce(status: number, forbidden = MESSAGES[status]): void {
	if (status !== core.Allowed) {
		throw error(status, status === core.Forbidden ? forbidden : MESSAGES[status]);
	}
}

export function requireUser(locals: App.Locals): AuthenticatedUser {
	enforce(core.UserGate(Boolean(locals.user)));
	return locals.user as AuthenticatedUser;
}

export function requireAdmin(locals: App.Locals): AuthenticatedUser {
	const { user } = locals;
	enforce(core.AdminGate(Boolean(user), user?.isOwner === true, user?.isAdmin === true));
	return user as AuthenticatedUser;
}

export function requireOwner(locals: App.Locals): AuthenticatedUser {
	const { user } = locals;
	enforce(core.OwnerGate(Boolean(user), user?.isOwner === true), 'Owner access required');
	return user as AuthenticatedUser;
}
