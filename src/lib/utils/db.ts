/**
 * Database utility functions for D1
 */
import type { D1Database } from '@cloudflare/workers-types';
import { createSessionToken, hashSessionToken } from './session';
import { deleteInBatches } from '$lib/server/bounded-delete';

export interface User {
	id: string;
	email: string;
	name?: string;
	created_at: Date;
}

export interface Session {
	id: string;
	user_id: string;
	expires_at: Date;
}

export interface CreatedSession extends Session {
	token: string;
}

/**
 * Create a new user in the database
 */
export async function createUser(db: D1Database, email: string, name?: string): Promise<User> {
	// Generate UUID (Cloudflare Workers supports crypto.randomUUID)
	const id = crypto.randomUUID();
	const stmt = db.prepare('INSERT INTO users (id, email, name) VALUES (?, ?, ?) RETURNING *');
	const result = await stmt.bind(id, email, name || null).first<User>();

	if (!result) {
		throw new Error('Failed to create user');
	}

	return result;
}

/**
 * Find user by email
 */
export async function findUserByEmail(db: D1Database, email: string): Promise<User | null> {
	const stmt = db.prepare('SELECT * FROM users WHERE email = ?');
	return await stmt.bind(email).first<User>();
}

/**
 * Find user by ID
 */
export async function findUserById(db: D1Database, id: string): Promise<User | null> {
	const stmt = db.prepare('SELECT * FROM users WHERE id = ?');
	return await stmt.bind(id).first<User>();
}

/**
 * Create a new session
 */
export async function createSession(
	db: D1Database,
	userId: string,
	expiresInDays: number = 30,
	/** The session this one replaces. Both changes happen in one batch, or neither does. */
	replacesToken?: string
): Promise<CreatedSession> {
	const token = createSessionToken();
	const id = await hashSessionToken(token);
	const expiresAt = new Date();
	expiresAt.setDate(expiresAt.getDate() + expiresInDays);

	const insert = db
		.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
		.bind(id, userId, expiresAt.toISOString());
	if (replacesToken) {
		const oldId = await hashSessionToken(replacesToken);
		await db.batch([insert, db.prepare('DELETE FROM sessions WHERE id = ?').bind(oldId)]);
	} else {
		await insert.run();
	}
	return { id, token, user_id: userId, expires_at: expiresAt };
}

/**
 * Find session by ID and check if it's valid
 */
export async function findValidSession(db: D1Database, sessionId: string): Promise<Session | null> {
	sessionId = await hashSessionToken(sessionId);
	// expires_at is stored as an ISO string ('...T10:00:00.000Z') and datetime('now') returns
	// '... 10:00:00'. Compared as text, 'T' sorts after the space, so an unnormalized comparison
	// keeps an expired session valid until the end of its expiry day. Normalize both sides.
	const stmt = db.prepare(
		"SELECT * FROM sessions WHERE id = ? AND datetime(expires_at) > datetime('now')"
	);
	return await stmt.bind(sessionId).first<Session>();
}

/**
 * Delete session (logout)
 */
export async function deleteSession(db: D1Database, sessionId: string): Promise<void> {
	sessionId = await hashSessionToken(sessionId);
	const stmt = db.prepare('DELETE FROM sessions WHERE id = ?');
	await stmt.bind(sessionId).run();
}

/**
 * Clean up expired sessions
 */
export async function cleanupExpiredSessions(db: D1Database): Promise<void> {
	// Bounded: a long backlog drains over several runs and never spends the day's D1 writes.
	await deleteInBatches(db, { table: 'sessions', where: "datetime(expires_at) < datetime('now')" });
}
