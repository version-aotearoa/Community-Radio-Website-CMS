import {
	getEpisodeArchive,
	getEpisodeTrackMatches,
	getPublicTrackCount,
	type EpisodeListItem,
	type EpisodeMatchSummary
} from '$lib/server/shows';
import { getTrackTags } from '$lib/server/trackTags';
import { parseTags } from '$lib/trackTags';
import type { PageServerLoad } from './$types';

const MIN_QUERY = 2;

export const load: PageServerLoad = async ({ url, platform }) => {
	const db = platform!.env.DB;
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);

	const trackTotal = await getPublicTrackCount(db);
	const vocabulary = await getTrackTags(db);
	const tags = vocabulary.map((t) => ({ id: t.id, label: t.label }));
	// ?tags=local,nz — legacy ?local=1 maps to the local tag.
	const raw =
		url.searchParams.get('tags') ?? (url.searchParams.get('local') === '1' ? 'local' : '');
	const known = new Set(tags.map((t) => t.id));
	const selectedTags = parseTags(raw).filter((tag) => known.has(tag));

	const archive = await getEpisodeArchive(db);
	let episodes: Array<EpisodeListItem & Partial<EpisodeMatchSummary>>;
	if (q.length >= MIN_QUERY || selectedTags.length > 0) {
		const matches = await getEpisodeTrackMatches(db, q, { tags: selectedTags });
		episodes = archive
			.filter((episode) => matches[episode.id])
			.map((episode) => ({ ...episode, ...matches[episode.id] }));
	} else {
		episodes = archive;
	}

	return { q, tags, selectedTags, trackTotal, episodes };
};
