import { error } from '@sveltejs/kit';
import { getBroadcast, getShow, getTracklist } from '$lib/server/shows';
import { episodeArtOrDefault, proxiedMediaUrl } from '$lib/azuracast';
import { isBandcampPageUrl } from '$lib/bandcamp';
import { parseTags, tagLabel } from '$lib/trackTags';
import { getTrackTagMap } from '$lib/server/trackTags';
import type { PageServerLoad } from './$types';

/**
 * Standalone player for one episode, for hosting on other sites.
 *
 * The page itself is framed by third parties, so the layout drops all site
 * chrome (see +layout.svelte) and this route allows any ancestor. Everything
 * here is public episode data — no session, no chat.
 */
export const load: PageServerLoad = async ({ params, platform, setHeaders }) => {
	const db = platform!.env.DB;

	const [show, broadcast] = await Promise.all([
		getShow(db, params.showId),
		getBroadcast(db, params.broadcastId)
	]);

	// Canonical URL: the broadcast must belong to the show in the path, or
	// /embed/episode/<any-show>/<episode> would render a misleading card.
	if (!show || !broadcast || broadcast.cancelled || broadcast.show_id !== show.id) {
		error(404, 'Episode not found');
	}

	setHeaders({
		// `_headers` only covers static assets; Worker responses must set this.
		'content-security-policy': 'frame-ancestors *'
	});

	const tagLabels = await getTrackTagMap(db);

	// Only marks are useful in an embed: each one is a seek target.
	const tracks = (await getTracklist(db, broadcast.id))
		.filter((track) => track.mark_seconds !== null)
		.map((track) => ({
			id: track.id,
			title: track.title,
			artist: track.artist,
			markSeconds: track.mark_seconds as number,
			bandcampUrl: isBandcampPageUrl(track.url ?? '') ? track.url : null,
			tags: parseTags(track.tags).map((id) => ({ id, label: tagLabel(id, tagLabels) }))
		}))
		.sort((a, b) => a.markSeconds - b.markSeconds);

	return {
		embedTitle: `${show.title} — ${broadcast.date}`,
		show: { id: show.id, title: show.title },
		broadcast: { id: broadcast.id, date: broadcast.date },
		art: episodeArtOrDefault(broadcast.id, broadcast, show),
		/** Same-origin, Range-capable playback URL (null when there is no replay). */
		audio: proxiedMediaUrl(broadcast.replay_url),
		playable: Boolean(broadcast.replay_url),
		tracks
	};
};
