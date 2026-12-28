import type { D1Database } from '@cloudflare/workers-types';

/**
 * Guide history: what a guide held before each save, so a bad edit can be undone. Uses the
 * `guide_revisions` table (migration 0004). Deleting a guide deletes its history with it.
 */

/** Newest revisions kept per guide. */
export const REVISIONS_KEPT = 50;

export interface GuideSnapshot {
	title: string;
	slug: string;
	status: string;
	fields: Record<string, unknown>;
	seoTitle: string | null;
	seoDescription: string | null;
	seoImage: string | null;
}

export interface Revision {
	id: string;
	number: number;
	summary: string | null;
	editor: string | null;
	createdAt: string;
	snapshot: GuideSnapshot;
}

export interface StoredGuide {
	id: string;
	title: string;
	slug: string;
	status: string;
	fields: string;
	seo_title: string | null;
	seo_description: string | null;
	seo_image: string | null;
}

interface RevisionRow {
	id: string;
	revision_number: number;
	change_summary: string | null;
	editor: string | null;
	created_at: string;
	fields_snapshot: string;
}

function parseObject(json: string): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(json);
		return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

/**
 * Keep the guide as it was, given its stored row from before the change. Never throws: a lost
 * history entry must not stop a save.
 */
export async function recordRevision(
	db: D1Database,
	item: StoredGuide,
	editorId: string | null,
	summary: string | null = null
): Promise<void> {
	const itemId = item.id;
	try {
		const snapshot: GuideSnapshot = {
			title: item.title,
			slug: item.slug,
			status: item.status,
			fields: parseObject(item.fields),
			seoTitle: item.seo_title,
			seoDescription: item.seo_description,
			seoImage: item.seo_image
		};
		await db
			.prepare(
				`INSERT INTO guide_revisions
				   (id, content_item_id, revision_number, fields_snapshot, change_summary, edited_by)
				 SELECT ?, ?, COALESCE(MAX(revision_number), 0) + 1, ?, ?, ?
				 FROM guide_revisions WHERE content_item_id = ?`
			)
			.bind(crypto.randomUUID(), itemId, JSON.stringify(snapshot), summary, editorId, itemId)
			.run();
		await db
			.prepare(
				`DELETE FROM guide_revisions WHERE content_item_id = ? AND revision_number <=
				   (SELECT MAX(revision_number) FROM guide_revisions WHERE content_item_id = ?) - ?`
			)
			.bind(itemId, itemId, REVISIONS_KEPT)
			.run();
	} catch (err) {
		console.error('Could not record a guide revision:', err);
	}
}

function toRevision(row: RevisionRow): Revision {
	return {
		id: row.id,
		number: row.revision_number,
		summary: row.change_summary,
		editor: row.editor,
		createdAt: row.created_at,
		snapshot: parseObject(row.fields_snapshot) as unknown as GuideSnapshot
	};
}

const SELECT = `SELECT r.id, r.revision_number, r.change_summary, r.created_at, r.fields_snapshot,
	COALESCE(u.github_login, u.name) AS editor
	FROM guide_revisions r LEFT JOIN users u ON u.id = r.edited_by`;

export async function listRevisions(db: D1Database, itemId: string): Promise<Revision[]> {
	const result = await db
		.prepare(`${SELECT} WHERE r.content_item_id = ? ORDER BY r.revision_number DESC`)
		.bind(itemId)
		.all<RevisionRow>();
	return (result.results ?? []).map(toRevision);
}

/** The revision only if it belongs to this guide. */
export async function getRevision(
	db: D1Database,
	itemId: string,
	revisionId: string
): Promise<Revision | null> {
	const row = await db
		.prepare(`${SELECT} WHERE r.content_item_id = ? AND r.id = ?`)
		.bind(itemId, revisionId)
		.first<RevisionRow>();
	return row ? toRevision(row) : null;
}
