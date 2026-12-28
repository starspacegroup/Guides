import { AUDIT_RETENTION_DAYS, listAudit, listAuditActions, pruneAudit } from '$lib/server/audit';
import { requireOwner } from '$lib/server/auth-guards';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Who changed what. Owner only, because it shows what every admin did. */
export const load: PageServerLoad = async ({ locals, platform, url }) => {
	requireOwner(locals);
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'The site database is not available');

	// No scheduler on Pages: retention runs when the owner opens the log.
	await pruneAudit(db).catch(() => 0);
	const action = url.searchParams.get('action')?.trim().slice(0, 100) || undefined;
	return {
		rows: await listAudit(db, { action, limit: 500 }),
		actions: await listAuditActions(db),
		action: action ?? '',
		retentionDays: AUDIT_RETENTION_DAYS
	};
};
