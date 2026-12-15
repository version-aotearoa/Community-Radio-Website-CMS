/**
 * Track tag helpers. The vocabulary itself lives in the `track_tag` table
 * (Studio → Tags, migrations/0041); these functions only parse, serialise and
 * label the comma-separated ids stored in `track.tags`.
 */

export interface TrackTag {
	id: string;
	label: string;
	position: number;
}

const TAG_ID_RE = /^[a-z0-9][a-z0-9-]{0,23}$/;

/** Valid slug for a new tag id (immutable once created — it lives in track.tags). */
export function isValidTagId(id: string): boolean {
	return TAG_ID_RE.test(id);
}

/** Suggested id from a label: "Guest mix" → "guest-mix". */
export function slugifyTag(label: string): string {
	return label
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 24);
}

/**
 * Canonical ids from a stored value or list ("local, nz" → ['local', 'nz']).
 * Unknown ids are kept here so a deleted tag still displays as its raw id;
 * `serializeTags(input, allowed)` drops them on save.
 */
export function parseTags(raw: string | null | undefined): string[] {
	const out: string[] = [];
	for (const part of String(raw ?? '').split(/[,;|]/)) {
		const id = part.trim().toLowerCase();
		if (id && !out.includes(id)) out.push(id);
	}
	return out.sort();
}

/** Accepts an array or a delimited string → canonical stored string, optionally filtered to known ids. */
export function serializeTags(input: unknown, allowed?: Iterable<string>): string {
	const allow = allowed ? new Set(allowed) : null;
	const list = Array.isArray(input)
		? input
		: typeof input === 'string'
			? input.split(/[,;|]/)
			: [];
	const out: string[] = [];
	for (const item of list) {
		const id = String(item ?? '').trim().toLowerCase();
		if (!id || out.includes(id)) continue;
		if (allow && !allow.has(id)) continue;
		out.push(id);
	}
	return out.sort().join(',');
}

export function tagLabel(id: string, labels?: Record<string, string> | Map<string, string>): string {
	const label = labels instanceof Map ? labels.get(id) : labels?.[id];
	return label ?? id;
}
