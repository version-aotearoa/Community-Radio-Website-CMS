import { error } from '@sveltejs/kit';
import { isStaff } from '$lib/server/guard';
import { getPlaylist, getPlaylistTracks } from '$lib/server/playlists';
import { getTrackTagMap } from '$lib/server/trackTags';
import { parseTags } from '$lib/trackTags';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, platform }) => {
	const db = platform!.env.DB;
	const playlist = await getPlaylist(db, params.slug);
	if (!playlist || !playlist.published) error(404, 'Playlist not found');

	const [tracks, tagLabels] = await Promise.all([
		getPlaylistTracks(db, playlist),
		getTrackTagMap(db)
	]);

	return {
		playlist: {
			id: playlist.id,
			title: playlist.title,
			description: playlist.description,
			tags: parseTags(playlist.tags),
			sort: playlist.sort,
			image: playlist.image ?? null
		},
		tracks,
		tagLabels,
		canEdit: isStaff(locals.user)
	};
};
