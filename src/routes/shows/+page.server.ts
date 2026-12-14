import {
	getEpisodeArchive,
	getEpisodeTrackMatches,
	getPublicTrackCount,
	getSchedule,
	type EpisodeListItem,
	type EpisodeMatchSummary
} from '$lib/server/shows';
import type { PageServerLoad } from './$types';

const MIN_QUERY = 2;

export const load: PageServerLoad = async ({ url, platform }) => {
	const db = platform!.env.DB;
	const view = url.searchParams.get('view') === 'episodes' ? 'episodes' : 'shows';
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
	const localOnly = url.searchParams.get('local') === '1';

	let episodes: Array<EpisodeListItem & Partial<EpisodeMatchSummary>> = [];
	let trackTotal = 0;
	if (view === 'episodes') {
		trackTotal = await getPublicTrackCount(db);
		const archive = await getEpisodeArchive(db);
		if (q.length >= MIN_QUERY || localOnly) {
			const matches = await getEpisodeTrackMatches(db, q, { localOnly });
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
		local: localOnly,
		trackTotal,
		shows: await getSchedule(db),
		episodes
	};
};
