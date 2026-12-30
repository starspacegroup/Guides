/**
 * Account Merge Service
 *
 * Handles merging two user accounts together when a social account
 * that's already linked to one user is connected to another user.
 * Instead of showing an error, we seamlessly merge the accounts.
 */

interface D1Database {
	prepare(query: string): D1PreparedStatement;
	batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

interface D1PreparedStatement {
	bind(...values: unknown[]): D1PreparedStatement;
	first<T = unknown>(): Promise<T | null>;
	run(): Promise<D1Result>;
	all<T = unknown>(): Promise<D1Result<T>>;
}

interface D1Result<T = unknown> {
	success: boolean;
	results?: T[];
	error?: string;
}

/**
 * Merges the source user's data into the target user, then deletes the source user.
 *
 * This function:
 * 1. Checks if the source user is an admin (to preserve admin status)
 * 2. Transfers all oauth_accounts from source to target
 * 3. Transfers all chat_messages from source to target
 * 4. Deletes the source user's sessions, so a cookie of the retired account stops working
 * 5. Makes the target an admin if the source was, and then ends the target's sessions too: a rights
 *    change always starts from a fresh sign-in (the OAuth flow issues one right after a merge)
 * 6. Deletes the source user
 *
 * @param db - The D1 database instance
 * @param sourceUserId - The user ID being merged FROM (will be deleted)
 * @param targetUserId - The user ID being merged INTO (will remain)
 */
export async function mergeAccounts(
	db: D1Database,
	sourceUserId: string,
	targetUserId: string
): Promise<void> {
	console.log(`[Account Merge] Merging user ${sourceUserId} into ${targetUserId}`);

	// First, check if source user is an admin
	const sourceUser = await db
		.prepare('SELECT is_admin FROM users WHERE id = ?')
		.bind(sourceUserId)
		.first<{ is_admin: number }>();

	const targetUser = await db
		.prepare('SELECT is_admin FROM users WHERE id = ?')
		.bind(targetUserId)
		.first<{ is_admin: number }>();

	const targetGainsAdmin = sourceUser?.is_admin === 1 && targetUser?.is_admin !== 1;

	// Prepare batch statements for atomic transfer of all data
	const statements: D1PreparedStatement[] = [];

	// Transfer oauth_accounts (except for ones that would cause duplicates)
	// We update user_id where it won't conflict with existing links
	statements.push(
		db
			.prepare('UPDATE oauth_accounts SET user_id = ? WHERE user_id = ?')
			.bind(targetUserId, sourceUserId)
	);

	// Transfer chat_messages
	statements.push(
		db
			.prepare('UPDATE chat_messages SET user_id = ? WHERE user_id = ?')
			.bind(targetUserId, sourceUserId)
	);

	// A session opened as the retired account must not become a session of the other one
	statements.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(sourceUserId));

	// Transfer CMS authorship and edit history. These columns are ON DELETE SET NULL, so the
	// delete below would silently strip attribution instead of moving it to the surviving user.
	statements.push(
		db
			.prepare('UPDATE content_items SET author_id = ? WHERE author_id = ?')
			.bind(targetUserId, sourceUserId)
	);
	statements.push(
		db
			.prepare('UPDATE content_items SET last_edited_by = ? WHERE last_edited_by = ?')
			.bind(targetUserId, sourceUserId)
	);
	statements.push(
		db
			.prepare('UPDATE guide_revisions SET edited_by = ? WHERE edited_by = ?')
			.bind(targetUserId, sourceUserId)
	);
	statements.push(
		db
			.prepare('UPDATE section_contributors SET granted_by = ? WHERE granted_by = ?')
			.bind(targetUserId, sourceUserId)
	);

	// Transfer section permissions. section_contributors is ON DELETE CASCADE, so the delete
	// below would drop them outright. UNIQUE (content_type_id, user_id) means the source's grant
	// for a section the target already holds cannot move, so drop that duplicate first and keep
	// the surviving user's existing role.
	statements.push(
		db
			.prepare(
				`DELETE FROM section_contributors
			 WHERE user_id = ?
			   AND content_type_id IN (SELECT content_type_id FROM section_contributors WHERE user_id = ?)`
			)
			.bind(sourceUserId, targetUserId)
	);
	statements.push(
		db
			.prepare('UPDATE section_contributors SET user_id = ? WHERE user_id = ?')
			.bind(targetUserId, sourceUserId)
	);

	// If source user was admin, make target user admin too
	if (targetGainsAdmin) {
		statements.push(db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').bind(targetUserId));
		statements.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetUserId));
	}

	// Delete the source user. Everything worth keeping has been moved above; CASCADE now only
	// clears rows that belong to the retired account itself.
	statements.push(db.prepare('DELETE FROM users WHERE id = ?').bind(sourceUserId));

	// Execute all statements in a batch for atomicity
	await db.batch(statements);

	console.log(`[Account Merge] Successfully merged user ${sourceUserId} into ${targetUserId}`);
}
