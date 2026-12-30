/**
 * The `id`, `name` and label `for` of a credential field. The prefix is unique to this site, so a
 * password manager does not offer it the login of another app on the same host (guide: "Credential
 * forms post and have unique names").
 */
export const FIELD_PREFIX = 'guides';

export function fieldName(base: string): string {
	return `${FIELD_PREFIX}-${base}`;
}
