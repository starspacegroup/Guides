import type {
	ContentItemParsed,
	ContentTagParsed,
	ContentTypeParsed,
	ContentTypeSettings
} from '$lib/cms/types';

type PublicSettings = Pick<ContentTypeSettings, 'routePrefix' | 'listTemplate' | 'itemTemplate'>;

/**
 * What a visitor may see of a section and its guides. Every field is named here, because a load's
 * result is public as it stands: `/section/guide/__data.json` returns all of it, shown or not. A
 * column added to the record stays private until someone adds it to one of these.
 */
export function publicContentType(type: ContentTypeParsed) {
	const settings: PublicSettings = {
		routePrefix: type.settings.routePrefix,
		listTemplate: type.settings.listTemplate,
		itemTemplate: type.settings.itemTemplate
	};
	return {
		id: type.id,
		slug: type.slug,
		name: type.name,
		description: type.description,
		fields: type.fields.map((field) => ({
			name: field.name,
			label: field.label,
			type: field.type
		})),
		settings
	};
}

export type PublicContentType = ReturnType<typeof publicContentType>;

/** The custom fields a card on a section page shows. */
const LIST_FIELDS = ['excerpt', 'featured_image', 'category', 'read_time', 'difficulty'];
/** Set by `enhanceGuideItem` on guides whose section does not declare it. */
const ADDED_FIELDS = ['header_demo'];

function pick(fields: Record<string, unknown>, names: Iterable<string>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const name of names) if (Object.hasOwn(fields, name)) out[name] = fields[name];
	return out;
}

const declared = (type: PublicContentType) => type.fields.map((field) => field.name);

function publicSummary(item: ContentItemParsed) {
	return {
		id: item.id,
		slug: item.slug,
		title: item.title,
		seoDescription: item.seoDescription,
		publishedAt: item.publishedAt
	};
}

/** One card. The body is left out: the page of cards does not show it. */
export function publicListItem(item: ContentItemParsed, type: PublicContentType) {
	const names = declared(type).filter((name) => LIST_FIELDS.includes(name));
	return { ...publicSummary(item), fields: pick(item.fields, names) };
}

/** One guide page. Only fields the section declares: anything else stored on the item stays private. */
export function publicItem(item: ContentItemParsed, type: PublicContentType) {
	return {
		...publicSummary(item),
		seoTitle: item.seoTitle,
		seoImage: item.seoImage,
		updatedAt: item.updatedAt,
		fields: pick(item.fields, [...declared(type), ...ADDED_FIELDS])
	};
}

export function publicTag(tag: ContentTagParsed) {
	return { name: tag.name, slug: tag.slug };
}
