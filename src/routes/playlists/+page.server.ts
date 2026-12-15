import { isStaff } from '$lib/server/guard';
import { getPublishedPlaylists, getPlaylistTracks } from '$lib/server/playlists';
import { getTrackTagMap } from '$lib/server/trackTags';
import { parseTags } from '$lib/trackTags';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, platform }) => {
	const db = platform!.env.DB;
	const [playlists, tagLabels] = await Promise.all([getPublishedPlaylists(db), getTrackTagMap(db)]);
	const cards = await Promise.all(
		playlists.map(async (playlist) => ({
			id: playlist.id,
			title: playlist.title,
			description: playlist.description,
			tags: parseTags(playlist.tags),
			image: playlist.image ?? null,
			count: (await getPlaylistTracks(db, playlist)).length
		}))
	);
	return { playlists: cards, tagLabels, canEdit: isStaff(locals.user) };
};
