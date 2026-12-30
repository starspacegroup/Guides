import { getContentItem, getContentTypeBySlug, updateContentItem } from '$lib/services/cms';
import { requireAdmin } from '$lib/server/auth-guards';
import { isPiiRevealed, maskGeneric, PII_REVEAL_COOKIE } from '$lib/server/pii-mask';
import { keepOldAddress } from '$lib/server/moved-guides';
import { getRevision, listRevisions, recordRevision } from '$lib/server/revisions';
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

async function find(platform: App.Platform | undefined, typeSlug: string, itemId: string) {
	const db = platform?.env?.DB;
	if (!db) throw error(503, 'The site database is not available');
	const type = await getContentTypeBySlug(db, typeSlug);
	const item = type ? await getContentItem(db, itemId) : null;
	if (!type || !item || item.contentTypeId !== type.id) throw error(404, 'Guide not found');
	return { db, type, item };
}

export const load: PageServerLoad = async ({ locals, platform, params, cookies }) => {
	const user = requireAdmin(locals);
	const { db, type, item } = await find(platform, params.type, params.item);
	const revisions = await listRevisions(db, item.id);
	const revealed = isPiiRevealed(user, cookies.get(PII_REVEAL_COOKIE));
	return {
		type: { slug: type.slug, name: type.name },
		item: { id: item.id, title: item.title },
		revisions: revealed
			? revisions
			: revisions.map((entry) => ({
					...entry,
					editor: entry.editor && maskGeneric(entry.editor)
				}))
	};
};

export const actions: Actions = {
	restore: async ({ locals, platform, params, request }) => {
		const user = requireAdmin(locals);
		const { db, type, item } = await find(platform, params.type, params.item);
		const id = String((await request.formData()).get('revision') ?? '');
		const revision = await getRevision(db, item.id, id);
		if (!revision) return fail(404, { problem: 'That version no longer exists.' });

		const { title, slug, fields, seoTitle, seoDescription, seoImage } = revision.snapshot;
		try {
			// Status stays as it is: restoring text never publishes or unpublishes a guide.
			const restored = await updateContentItem(db, item.id, {
				title,
				slug,
				fields,
				seoTitle,
				seoDescription,
				seoImage,
				// The current text becomes a version itself, so a restore can be undone.
				beforeWrite: (stored) =>
					recordRevision(db, stored, user.id, `Before restoring version ${revision.number}`)
			});
			if (restored) await keepOldAddress(db, type, item, restored);
		} catch {
			return fail(409, { problem: 'Another guide now uses the address of that version.' });
		}
		return { message: `Restored version ${revision.number}.` };
	}
};
