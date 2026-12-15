import {
	getEpisodeArchive,
	getEpisodeTrackMatches,
	getPublicTrackCount,
	getSchedule,
	type EpisodeListItem,
	type EpisodeMatchSummary
} from '$lib/server/shows';
import { getTrackTags } from '$lib/server/trackTags';
import { parseTags } from '$lib/trackTags';
import type { PageServerLoad } from './$types';

const MIN_QUERY = 2;

export const load: PageServerLoad = async ({ url, platform }) => {
	const db = platform!.env.DB;
	const view = url.searchParams.get('view') === 'episodes' ? 'episodes' : 'shows';
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);

	let episodes: Array<EpisodeListItem & Partial<EpisodeMatchSummary>> = [];
	let trackTotal = 0;
	let tags: { id: string; label: string }[] = [];
	let selectedTags: string[] = [];
	if (view === 'episodes') {
		trackTotal = await getPublicTrackCount(db);
		const vocabulary = await getTrackTags(db);
		tags = vocabulary.map((t) => ({ id: t.id, label: t.label }));
		// ?tags=local,nz — legacy ?local=1 maps to the local tag.
		const raw =
			url.searchParams.get('tags') ?? (url.searchParams.get('local') === '1' ? 'local' : '');
		const known = new Set(tags.map((t) => t.id));
		selectedTags = parseTags(raw).filter((tag) => known.has(tag));

		const archive = await getEpisodeArchive(db);
		if (q.length >= MIN_QUERY || selectedTags.length > 0) {
			const matches = await getEpisodeTrackMatches(db, q, { tags: selectedTags });
			episodes = archive
				.filter((episode) => matches[episode.id])
				.map((episode) => ({ ...episode, ...matches[episode.id] }));
		} else {
			episodes = archive;
		}
	}

	return {
		view,
		q,
		tags,
		selectedTags,
		trackTotal,
		shows: await getSchedule(db),
		episodes
	};
};
