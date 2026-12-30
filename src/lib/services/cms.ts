/**
 * CMS Service
 *
 * Database operations for the content management system.
 * All functions take a D1Database instance as the first parameter,
 * following the existing service pattern.
 */

import { contentTypeRegistry } from '$lib/cms/registry';
import type {
	ContentItem,
	ContentItemFilters,
	ContentItemParsed,
	ContentTag,
	ContentTagParsed,
	ContentType,
	ContentTypeParsed,
	CreateContentItemInput,
	CreateContentTypeInput,
	PaginatedResult,
	PublicGuideCollection,
	UpdateContentItemInput,
	UpdateContentTypeInput
} from '$lib/cms/types';
import { generateSlug, parseContentItem, parseContentTag, parseContentType } from '$lib/cms/utils';
import type { D1Database } from '@cloudflare/workers-types';

function getPreferredGuideItemSort(contentType: ContentTypeParsed): {
	sortBy: string;
	sortDirection: 'asc' | 'desc';
} {
	if (contentType.purpose === 'guide_section') {
		return {
			sortBy: 'sort_order',
			sortDirection: 'asc'
		};
	}

	return {
		sortBy: contentType.settings.defaultSort || 'published_at',
		sortDirection: contentType.settings.defaultSortDirection || 'desc'
	};
}

/**
 * Sync content type definitions from the code registry to D1.
 * Inserts new types and updates changed ones. Safe to call on every request.
 *
 * Concurrent callers share one run. A run that has not settled within
 * SYNC_WAIT_MS is abandoned by its waiters, who run their own: the statements
 * are idempotent, and on Workers the request that owns a shared promise can be
 * cancelled, which would otherwise leave it pending for ever.
 */
export function syncContentTypes(db: D1Database): Promise<void> {
	const shared = syncFlights.get(db);
	if (shared) return waitForSync(db, shared);
	const flight = runContentTypeSync(db).finally(() => {
		if (syncFlights.get(db) === flight) syncFlights.delete(db);
	});
	syncFlights.set(db, flight);
	return flight;
}

const SYNC_WAIT_MS = 5000;
const syncFlights = new WeakMap<D1Database, Promise<void>>();

async function waitForSync(db: D1Database, flight: Promise<void>): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const stalled = new Promise<'stalled'>((resolve) => {
		timer = setTimeout(() => resolve('stalled'), SYNC_WAIT_MS);
	});
	try {
		if ((await Promise.race([flight, stalled])) !== 'stalled') return;
	} finally {
		clearTimeout(timer);
	}
	if (syncFlights.get(db) === flight) syncFlights.delete(db);
	await runContentTypeSync(db);
}

async function runContentTypeSync(db: D1Database): Promise<void> {
	// Get existing types from DB
	const existing = await db
		.prepare(
			'SELECT id, slug, name, description, fields, settings, icon, purpose, visibility, submission_policy FROM content_types'
		)
		.all<{
			id: string;
			slug: string;
			name: string;
			description: string | null;
			fields: string;
			settings: string;
			icon: string;
			purpose: string | null;
			visibility: string | null;
			submission_policy: string | null;
		}>();

	const existingBySlug = new Map((existing.results || []).map((row) => [row.slug, row]));

	const statements: any[] = [];

	for (let i = 0; i < contentTypeRegistry.length; i++) {
		const def = contentTypeRegistry[i];
		const fieldsJson = JSON.stringify(def.fields);
		const settingsJson = JSON.stringify(def.settings);
		const purpose = def.purpose || 'general';
		const visibility = def.visibility || 'public';
		const submissionPolicy = def.submissionPolicy || 'admin_only';
		const existingType = existingBySlug.get(def.slug);

		if (!existingType) {
			// Insert new type (mark as system)
			const id = crypto.randomUUID();
			statements.push(
				db
					.prepare(
						`INSERT INTO content_types (id, slug, name, description, fields, settings, icon, sort_order, is_system, purpose, visibility, submission_policy)
						 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
						 ON CONFLICT(slug) DO NOTHING`
					)
					.bind(
						id,
						def.slug,
						def.name,
						def.description,
						fieldsJson,
						settingsJson,
						def.icon,
						i,
						purpose,
						visibility,
						submissionPolicy
					)
			);
		} else {
			// Update if changed (also ensure is_system = 1)
			const hasChanged =
				existingType.name !== def.name ||
				existingType.description !== def.description ||
				existingType.fields !== fieldsJson ||
				existingType.settings !== settingsJson ||
				existingType.icon !== def.icon ||
				existingType.purpose !== purpose ||
				existingType.visibility !== visibility ||
				existingType.submission_policy !== submissionPolicy;

			if (hasChanged) {
				statements.push(
					db
						.prepare(
							`UPDATE content_types
							 SET name = ?, description = ?, fields = ?, settings = ?, icon = ?, sort_order = ?, is_system = 1, purpose = ?, visibility = ?, submission_policy = ?, updated_at = CURRENT_TIMESTAMP
							 WHERE slug = ?`
						)
						.bind(
							def.name,
							def.description,
							fieldsJson,
							settingsJson,
							def.icon,
							i,
							purpose,
							visibility,
							submissionPolicy,
							def.slug
						)
				);
			}
		}
	}

	if (statements.length > 0) {
		await db.batch(statements);
	}
}

/**
 * Get all content types (parsed).
 */
export async function getContentTypes(db: D1Database): Promise<ContentTypeParsed[]> {
	const result = await db
		.prepare('SELECT * FROM content_types ORDER BY sort_order ASC, id ASC')
		.all<ContentType>();

	return (result.results || []).map(parseContentType);
}

/**
 * Get a content type by slug (parsed).
 */
export async function getContentTypeBySlug(
	db: D1Database,
	slug: string
): Promise<ContentTypeParsed | null> {
	const row = await db
		.prepare('SELECT * FROM content_types WHERE slug = ?')
		.bind(slug)
		.first<ContentType>();

	return row ? parseContentType(row) : null;
}

/**
 * Get public guide collections that actually have published items.
 */
export async function getPublicGuideCollections(
	db: D1Database,
	itemsPerType: number | null = 3,
	options: { excerpts?: boolean } = {}
): Promise<PublicGuideCollection[]> {
	await syncContentTypes(db);

	const contentTypes = await getContentTypes(db);
	const publicTypes = contentTypes.filter(
		(contentType) =>
			contentType.settings.isPublic !== false &&
			contentType.visibility === 'public' &&
			contentType.purpose === 'guide_section'
	);

	const collections = await Promise.all(
		publicTypes.map(async (contentType) => {
			const href = contentType.settings.routePrefix || `/${contentType.slug}`;
			const firstPageSize = itemsPerType ?? 1;
			const preferredSort = getPreferredGuideItemSort(contentType);
			const result = await listContentItems(db, contentType.id, {
				status: 'published',
				page: 1,
				pageSize: firstPageSize,
				sortBy: preferredSort.sortBy,
				sortDirection: preferredSort.sortDirection
			});
			const finalResult =
				itemsPerType === null && result.total > firstPageSize
					? await listContentItems(db, contentType.id, {
							status: 'published',
							page: 1,
							pageSize: result.total,
							sortBy: preferredSort.sortBy,
							sortDirection: preferredSort.sortDirection
						})
					: result;

			return {
				slug: contentType.slug,
				name: contentType.name,
				description: contentType.description || '',
				icon: contentType.icon,
				href,
				publishedCount: finalResult.total,
				items: finalResult.items.map((item) => ({
					title: item.title,
					href: `${href}/${item.slug}`,
					publishedAt: item.publishedAt,
					...(options.excerpts && typeof item.fields.excerpt === 'string'
						? { excerpt: item.fields.excerpt }
						: {})
				}))
			};
		})
	);

	return collections.filter((collection) => collection.publishedCount > 0);
}

/**
 * Create a new content item.
 */
export async function createContentItem(
	db: D1Database,
	input: CreateContentItemInput
): Promise<ContentItemParsed | null> {
	// Resolve content type
	const contentType = await db
		.prepare('SELECT * FROM content_types WHERE slug = ?')
		.bind(input.contentTypeSlug)
		.first<ContentType>();

	if (!contentType) {
		return null;
	}

	const id = crypto.randomUUID();
	const slug = input.slug || generateSlug(input.title);
	const status = input.status || 'draft';
	const fieldsJson = JSON.stringify(input.fields);
	const publishedAt = status === 'published' ? new Date().toISOString() : null;
	const nextSortOrderResult = await db
		.prepare(
			'SELECT COALESCE(MAX(sort_order), -1) + 1 as next_sort_order FROM content_items WHERE content_type_id = ?'
		)
		.bind(contentType.id)
		.first<{ next_sort_order: number }>();
	const nextSortOrder = nextSortOrderResult?.next_sort_order ?? 0;

	// Check slug uniqueness within this content type
	const existingSlug = await db
		.prepare('SELECT id FROM content_items WHERE content_type_id = ? AND slug = ?')
		.bind(contentType.id, slug)
		.first();

	if (existingSlug) {
		// Append a random suffix to make it unique
		const uniqueSlug = `${slug}-${crypto.randomUUID().slice(0, 8)}`;
		const row = await db
			.prepare(
				`INSERT INTO content_items (id, content_type_id, slug, title, status, fields, seo_title, seo_description, seo_image, author_id, published_at, sort_order)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
				 RETURNING *`
			)
			.bind(
				id,
				contentType.id,
				uniqueSlug,
				input.title,
				status,
				fieldsJson,
				input.seoTitle || null,
				input.seoDescription || null,
				input.seoImage || null,
				input.authorId || null,
				publishedAt,
				nextSortOrder
			)
			.first<ContentItem>();

		return row ? parseContentItem(row) : null;
	}

	const row = await db
		.prepare(
			`INSERT INTO content_items (id, content_type_id, slug, title, status, fields, seo_title, seo_description, seo_image, author_id, published_at, sort_order)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			 RETURNING *`
		)
		.bind(
			id,
			contentType.id,
			slug,
			input.title,
			status,
			fieldsJson,
			input.seoTitle || null,
			input.seoDescription || null,
			input.seoImage || null,
			input.authorId || null,
			publishedAt,
			nextSortOrder
		)
		.first<ContentItem>();

	if (row && input.tagIds && input.tagIds.length > 0) {
		await setItemTags(db, row.id, input.tagIds);
	}

	return row ? parseContentItem(row) : null;
}

/**
 * Get a content item by ID (parsed).
 */
export async function getContentItem(
	db: D1Database,
	id: string
): Promise<ContentItemParsed | null> {
	const row = await db
		.prepare('SELECT * FROM content_items WHERE id = ?')
		.bind(id)
		.first<ContentItem>();

	return row ? parseContentItem(row) : null;
}

/**
 * Get a content item by content type ID and slug (parsed).
 */
export async function getContentItemBySlug(
	db: D1Database,
	contentTypeId: string,
	slug: string
): Promise<ContentItemParsed | null> {
	const row = await db
		.prepare('SELECT * FROM content_items WHERE content_type_id = ? AND slug = ?')
		.bind(contentTypeId, slug)
		.first<ContentItem>();

	return row ? parseContentItem(row) : null;
}

/**
 * List content items for a type with pagination and filtering.
 */
export async function listContentItems(
	db: D1Database,
	contentTypeId: string,
	filters: ContentItemFilters = {}
): Promise<PaginatedResult<ContentItemParsed>> {
	const page = filters.page || 1;
	const pageSize = filters.pageSize || 12;
	const offset = (page - 1) * pageSize;
	const sortBy = filters.sortBy || 'created_at';
	const sortDirection = filters.sortDirection || 'desc';

	// Build WHERE clause
	const conditions: string[] = ['content_type_id = ?'];
	const params: unknown[] = [contentTypeId];

	if (filters.status) {
		conditions.push('status = ?');
		params.push(filters.status);
	}

	if (filters.authorId) {
		conditions.push('author_id = ?');
		params.push(filters.authorId);
	}

	if (filters.search) {
		conditions.push('(title LIKE ? OR slug LIKE ?)');
		const searchTerm = `%${filters.search}%`;
		params.push(searchTerm, searchTerm);
	}

	const whereClause = conditions.join(' AND ');

	// Get total count
	const countResult = await db
		.prepare(`SELECT COUNT(*) as count FROM content_items WHERE ${whereClause}`)
		.bind(...params)
		.first<{ count: number }>();

	const total = countResult?.count || 0;

	// Get items
	// Allowlist the sort column to prevent SQL injection
	const allowedSortColumns = [
		'sort_order',
		'created_at',
		'updated_at',
		'published_at',
		'title',
		'slug',
		'status'
	];
	const safeSortBy = allowedSortColumns.includes(sortBy) ? sortBy : 'created_at';
	const safeSortDir = sortDirection === 'asc' ? 'ASC' : 'DESC';

	const result = await db
		.prepare(
			`SELECT * FROM content_items WHERE ${whereClause}
			 ORDER BY ${safeSortBy} ${safeSortDir}, id ASC
			 LIMIT ? OFFSET ?`
		)
		.bind(...params, pageSize, offset)
		.all<ContentItem>();

	const items = (result.results || []).map(parseContentItem);

	return {
		items,
		total,
		page,
		pageSize,
		totalPages: Math.ceil(total / pageSize)
	};
}

/**
 * Persist a manual item order for a content type.
 */
export async function reorderContentItems(
	db: D1Database,
	contentTypeId: string,
	itemIds: string[]
): Promise<boolean> {
	if (itemIds.length === 0) {
		return false;
	}

	const placeholders = itemIds.map(() => '?').join(', ');
	const countResult = await db
		.prepare(
			`SELECT COUNT(*) as count FROM content_items WHERE content_type_id = ? AND id IN (${placeholders})`
		)
		.bind(contentTypeId, ...itemIds)
		.first<{ count: number }>();

	if ((countResult?.count || 0) !== itemIds.length) {
		return false;
	}

	await db.batch(
		itemIds.map((itemId, index) =>
			db
				.prepare(
					`UPDATE content_items
					 SET sort_order = ?, updated_at = CURRENT_TIMESTAMP
					 WHERE id = ? AND content_type_id = ?`
				)
				.bind(index, itemId, contentTypeId)
		)
	);

	return true;
}

/**
 * Update a content item.
 */
export async function updateContentItem(
	db: D1Database,
	id: string,
	input: UpdateContentItemInput
): Promise<ContentItemParsed | null> {
	// Get existing item
	const existing = await db
		.prepare('SELECT * FROM content_items WHERE id = ?')
		.bind(id)
		.first<ContentItem>();

	if (!existing) {
		return null;
	}
	await input.beforeWrite?.(existing);

	const title = input.title ?? existing.title;
	const slug = input.slug ?? existing.slug;
	const status = input.status ?? existing.status;
	const fields = input.fields ? JSON.stringify(input.fields) : existing.fields;
	const seoTitle = input.seoTitle !== undefined ? input.seoTitle : existing.seo_title;
	const seoDescription =
		input.seoDescription !== undefined ? input.seoDescription : existing.seo_description;
	const seoImage = input.seoImage !== undefined ? input.seoImage : existing.seo_image;

	// Set published_at when first publishing
	let publishedAt = existing.published_at;
	if (status === 'published' && existing.status !== 'published') {
		publishedAt = new Date().toISOString();
	}

	const row = await db
		.prepare(
			`UPDATE content_items
			 SET title = ?, slug = ?, status = ?, fields = ?,
			     seo_title = ?, seo_description = ?, seo_image = ?,
			     published_at = ?, updated_at = CURRENT_TIMESTAMP
			 WHERE id = ?
			 RETURNING *`
		)
		.bind(title, slug, status, fields, seoTitle, seoDescription, seoImage, publishedAt, id)
		.first<ContentItem>();

	if (row && input.tagIds) {
		await setItemTags(db, id, input.tagIds);
	}

	return row ? parseContentItem(row) : null;
}

/**
 * Delete a content item.
 */
export async function deleteContentItem(db: D1Database, id: string): Promise<boolean> {
	const result = await db.prepare('DELETE FROM content_items WHERE id = ?').bind(id).run();

	return (result.meta?.changes || 0) > 0;
}

/**
 * Create a content tag for a content type.
 */
export async function createContentTag(
	db: D1Database,
	contentTypeId: string,
	name: string
): Promise<ContentTagParsed | null> {
	const id = crypto.randomUUID();
	const slug = generateSlug(name);

	const row = await db
		.prepare(
			`INSERT INTO content_tags (id, content_type_id, name, slug)
			 VALUES (?, ?, ?, ?)
			 RETURNING *`
		)
		.bind(id, contentTypeId, name, slug)
		.first<ContentTag>();

	return row ? parseContentTag(row) : null;
}

/**
 * Get all tags for a content type.
 */
export async function getTagsForType(
	db: D1Database,
	contentTypeId: string
): Promise<ContentTagParsed[]> {
	const result = await db
		.prepare('SELECT * FROM content_tags WHERE content_type_id = ? ORDER BY name ASC, id ASC')
		.bind(contentTypeId)
		.all<ContentTag>();

	return (result.results || []).map(parseContentTag);
}

/**
 * Delete a content tag.
 */
export async function deleteContentTag(db: D1Database, tagId: string): Promise<boolean> {
	const result = await db.prepare('DELETE FROM content_tags WHERE id = ?').bind(tagId).run();

	return (result.meta?.changes || 0) > 0;
}

/**
 * Set tags for a content item (replaces existing).
 */
export async function setItemTags(db: D1Database, itemId: string, tagIds: string[]): Promise<void> {
	const statements: any[] = [
		db.prepare('DELETE FROM content_item_tags WHERE content_item_id = ?').bind(itemId)
	];

	for (const tagId of tagIds) {
		statements.push(
			db
				.prepare('INSERT INTO content_item_tags (content_item_id, content_tag_id) VALUES (?, ?)')
				.bind(itemId, tagId)
		);
	}

	await db.batch(statements);
}

/**
 * Get tags for a content item.
 */
export async function getItemTags(db: D1Database, itemId: string): Promise<ContentTagParsed[]> {
	const result = await db
		.prepare(
			`SELECT ct.* FROM content_tags ct
			 INNER JOIN content_item_tags cit ON ct.id = cit.content_tag_id
			 WHERE cit.content_item_id = ?
			 ORDER BY ct.name ASC, ct.id ASC`
		)
		.bind(itemId)
		.all<ContentTag>();

	return (result.results || []).map(parseContentTag);
}

// ─── Content Type Management (CRUD) ───────────────────────────────────────────

/**
 * Get a content type by ID (parsed).
 */
export async function getContentTypeById(
	db: D1Database,
	id: string
): Promise<ContentTypeParsed | null> {
	const row = await db
		.prepare('SELECT * FROM content_types WHERE id = ?')
		.bind(id)
		.first<ContentType>();

	return row ? parseContentType(row) : null;
}

/**
 * Get all content type slugs from DB (includes both system and user-created).
 */
export async function getAllContentTypeSlugs(db: D1Database): Promise<string[]> {
	const result = await db
		.prepare('SELECT slug FROM content_types ORDER BY sort_order ASC, id ASC')
		.all<{ slug: string }>();

	return (result.results || []).map((row) => row.slug);
}

/**
 * Check if a slug exists in the DB content types.
 */
export async function isContentTypeSlug(db: D1Database, slug: string): Promise<boolean> {
	const row = await db
		.prepare('SELECT id FROM content_types WHERE slug = ?')
		.bind(slug)
		.first<{ id: string }>();

	return row !== null;
}

/**
 * Create a new content type (user-created, not system).
 */
export async function createContentTypeInDB(
	db: D1Database,
	input: CreateContentTypeInput
): Promise<ContentTypeParsed | null> {
	const slug = input.slug || generateSlug(input.name);

	// Check if slug already exists
	const existing = await db
		.prepare('SELECT id FROM content_types WHERE slug = ?')
		.bind(slug)
		.first<{ id: string }>();

	if (existing) {
		return null; // Slug already taken
	}

	const id = crypto.randomUUID();
	const fieldsJson = JSON.stringify(input.fields || []);
	const settingsJson = JSON.stringify(input.settings || {});
	const icon = input.icon || 'document';

	// Get next sort_order
	const maxOrder = await db
		.prepare('SELECT MAX(sort_order) as max_order FROM content_types')
		.first<{ max_order: number | null }>();
	const sortOrder = (maxOrder?.max_order ?? -1) + 1;

	const row = await db
		.prepare(
			`INSERT INTO content_types (id, slug, name, description, fields, settings, icon, sort_order, is_system, purpose, visibility, submission_policy)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
			 RETURNING *`
		)
		.bind(
			id,
			slug,
			input.name,
			input.description || null,
			fieldsJson,
			settingsJson,
			icon,
			sortOrder,
			input.purpose || 'general',
			input.visibility || 'public',
			input.submissionPolicy || 'admin_only'
		)
		.first<ContentType>();

	return row ? parseContentType(row) : null;
}

/**
 * Update a content type.
 */
export async function updateContentTypeInDB(
	db: D1Database,
	id: string,
	input: UpdateContentTypeInput
): Promise<ContentTypeParsed | null> {
	// Build SET clause dynamically based on provided fields
	const setClauses: string[] = [];
	const params: unknown[] = [];

	if (input.name !== undefined) {
		setClauses.push('name = ?');
		params.push(input.name);
	}
	if (input.slug !== undefined) {
		setClauses.push('slug = ?');
		params.push(input.slug);
	}
	if (input.description !== undefined) {
		setClauses.push('description = ?');
		params.push(input.description);
	}
	if (input.icon !== undefined) {
		setClauses.push('icon = ?');
		params.push(input.icon);
	}
	if (input.purpose !== undefined) {
		setClauses.push('purpose = ?');
		params.push(input.purpose);
	}
	if (input.visibility !== undefined) {
		setClauses.push('visibility = ?');
		params.push(input.visibility);
	}
	if (input.submissionPolicy !== undefined) {
		setClauses.push('submission_policy = ?');
		params.push(input.submissionPolicy);
	}
	if (input.fields !== undefined) {
		setClauses.push('fields = ?');
		params.push(JSON.stringify(input.fields));
	}
	if (input.settings !== undefined) {
		setClauses.push('settings = ?');
		params.push(JSON.stringify(input.settings));
	}

	if (setClauses.length === 0) {
		// Nothing to update, just return current
		return getContentTypeById(db, id);
	}

	setClauses.push('updated_at = CURRENT_TIMESTAMP');
	params.push(id);

	const row = await db
		.prepare(`UPDATE content_types SET ${setClauses.join(', ')} WHERE id = ? RETURNING *`)
		.bind(...params)
		.first<ContentType>();

	return row ? parseContentType(row) : null;
}

/**
 * Delete a content type (only non-system types).
 */
export async function deleteContentTypeFromDB(
	db: D1Database,
	id: string
): Promise<{ success: boolean; reason?: string }> {
	// Check if the type exists and whether it's a system type
	const existing = await db
		.prepare('SELECT id, is_system FROM content_types WHERE id = ?')
		.bind(id)
		.first<{ id: string; is_system: number }>();

	if (!existing) {
		return { success: false, reason: 'Content type not found' };
	}

	if (existing.is_system === 1) {
		return { success: false, reason: 'Cannot delete system content type' };
	}

	// Delete the type (cascade will handle items and tags)
	await db.prepare('DELETE FROM content_types WHERE id = ?').bind(id).run();

	return { success: true };
}
