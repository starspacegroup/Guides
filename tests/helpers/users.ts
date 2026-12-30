import type { D1Database } from '@cloudflare/workers-types';

export const addUser = (db: D1Database, id: string, isAdmin = 0) =>
	db
		.prepare('INSERT INTO users (id, email, is_admin) VALUES (?, ?, ?)')
		.bind(id, `${id}@x.test`, isAdmin)
		.run();

/** Midnight UTC today, as the app writes dates: already past, but on the same day as "now". */
export const earlierToday = () => `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;

export const count = async (db: D1Database, sql: string) =>
	(await db.prepare(sql).first<{ c: number }>())!.c;
