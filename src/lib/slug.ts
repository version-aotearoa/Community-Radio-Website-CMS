/**
 * Slug helpers shared by server modules and the Studio UI.
 *
 * A slug is the URL-safe id used under /news/<slug> and /shows/<slug>: lowercase
 * alphanumerics separated by single hyphens. Kept dependency-free so client
 * components can import it without pulling in server code.
 */

/** Max length of a news post slug (which is also the post's primary key). */
export const NEWS_SLUG_MAX = 120;

/** Show slug: falls back to "show" when the title has no usable characters. */
export function slugify(title: string): string {
	return (
		title
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'show'
	);
}

/** Normalise a user-entered news slug; empty when nothing usable remains. */
export function normalizeNewsSlug(input: string): string {
	const slug = input
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, NEWS_SLUG_MAX)
		.replace(/-+$/g, '');
	return slug;
}
