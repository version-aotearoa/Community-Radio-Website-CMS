import { json } from '@sveltejs/kit';
import { getTrackSearchSuggestions } from '$lib/server/shows';
import { getTrackTags } from '$lib/server/trackTags';
import { parseTags } from '$lib/trackTags';
import type { RequestHandler } from './$types';

const MIN_QUERY = 2;

/** Autocomplete for the /search episode search: matching artists and tracks. */
export const GET: RequestHandler = async ({ url, platform }) => {
	const query = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
	if (query.length < MIN_QUERY) return json({ artists: [], tracks: [] });
	const db = platform!.env.DB;
	const known = new Set((await getTrackTags(db)).map((t) => t.id));
	const tags = parseTags(url.searchParams.get('tags')).filter((tag) => known.has(tag));
	return json(await getTrackSearchSuggestions(db, query, { tags }));
};
