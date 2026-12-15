import { json } from '@sveltejs/kit';
import { isStaff } from '$lib/server/guard';
import {
	deletePlaylist,
	getPlaylist,
	parsePlaylistInput,
	playlistAdminPayload,
	playlistCoverKey,
	savePlaylist
} from '$lib/server/playlists';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ request, params, locals, platform }) => {
	if (!isStaff(locals.user)) return json({ error: 'Forbidden' }, { status: 403 });
	const db = platform!.env.DB;

	const existing = await getPlaylist(db, params.id);
	if (!existing) return json({ error: 'Playlist not found' }, { status: 404 });

	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return json({ error: 'Bad request' }, { status: 400 });
	}

	const parsed = await parsePlaylistInput(db, body);
	if (!parsed.ok) return json({ error: parsed.error }, { status: 400 });

	// The id is immutable: it is the public URL and existing links depend on it.
	await savePlaylist(db, { id: params.id, ...parsed }, true);
	return json({ ok: true, ...(await playlistAdminPayload(db)) });
};

export const DELETE: RequestHandler = async ({ params, locals, platform }) => {
	if (!isStaff(locals.user)) return json({ error: 'Forbidden' }, { status: 403 });
	const db = platform!.env.DB;
	const deleted = await deletePlaylist(db, params.id);
	if (!deleted) return json({ error: 'Playlist not found' }, { status: 404 });
	await platform!.env.MEDIA.delete(playlistCoverKey(params.id));
	return json({ ok: true, ...(await playlistAdminPayload(db)) });
};
