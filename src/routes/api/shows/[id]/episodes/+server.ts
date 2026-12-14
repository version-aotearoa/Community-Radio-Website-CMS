import { json } from '@sveltejs/kit';
import { getPlayableEpisodes, getShow } from '$lib/server/shows';
import { episodeArtOrDefault } from '$lib/azuracast';
import type { RequestHandler } from './$types';

/**
 * Playable episodes of a show, oldest first, for the global player's
 * "continue into the next episode" behaviour. Public data only.
 */
export const GET: RequestHandler = async ({ params, platform }) => {
	const db = platform!.env.DB;
	const show = await getShow(db, params.id);
	if (!show) return json({ error: 'Show not found' }, { status: 404 });

	const rows = await getPlayableEpisodes(db, show.id);
	const episodes = rows.map((row) => ({
		id: row.id,
		date: row.date,
		title: row.show_title,
		subtitle: row.subtitle,
		replayUrl: row.replay_url,
		art: episodeArtOrDefault(
			row.id,
			{ art: row.art, replay_url: row.replay_url },
			{ image: row.show_image, dj_image: row.dj_image }
		)
	}));

	return json({ episodes }, { headers: { 'cache-control': 'public, max-age=60' } });
};
