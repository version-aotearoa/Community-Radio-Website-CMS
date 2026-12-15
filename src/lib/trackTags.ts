/**
 * Track tags — a small fixed vocabulary stored as a comma-separated list of
 * canonical ids in `track.tags` (migrations/0040). Adding a tag (e.g. `nz`,
 * `guest-mix`) is a one-line change here; no schema migration is needed.
 *
 * Unknown ids are dropped on both parse and serialize, so stored values are
 * always canonical (and string equality is safe for dirty-checking).
 */
export const TRACK_TAGS = [{ id: 'local', label: 'Local' }] as const;

const KNOWN = new Map<string, string>(TRACK_TAGS.map((t) => [t.id, t.label]));

/** Canonical ids from a stored value or list ("local, nz" → ['local']). */
export function parseTags(raw: string | null | undefined): string[] {
	const out: string[] = [];
	for (const part of String(raw ?? '').split(/[,;|]/)) {
		const id = part.trim().toLowerCase();
		if (id && KNOWN.has(id) && !out.includes(id)) out.push(id);
	}
	return out.sort();
}

/** Accepts an array or a delimited string → canonical stored string. */
export function serializeTags(input: unknown): string {
	const list = Array.isArray(input)
		? input
		: typeof input === 'string'
			? input.split(/[,;|]/)
			: [];
	const out: string[] = [];
	for (const item of list) {
		const id = String(item ?? '').trim().toLowerCase();
		if (id && KNOWN.has(id) && !out.includes(id)) out.push(id);
	}
	return out.sort().join(',');
}

export function tagLabel(id: string): string {
	return KNOWN.get(id) ?? id;
}
