import { json } from '@sveltejs/kit';
import { isStaff } from '$lib/server/guard';
import { slugify } from '$lib/slug';
import {
	getPlaylist,
	isValidPlaylistId,
	parsePlaylistInput,
	playlistAdminPayload,
	savePlaylist
} from '$lib/server/playlists';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform }) => {
	if (!isStaff(locals.user)) return json({ error: 'Forbidden' }, { status: 403 });
	return json(await playlistAdminPayload(platform!.env.DB));
};

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	if (!isStaff(locals.user)) return json({ error: 'Forbidden' }, { status: 403 });
	const db = platform!.env.DB;

	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return json({ error: 'Bad request' }, { status: 400 });
	}

	const parsed = await parsePlaylistInput(db, body);
	if (!parsed.ok) return json({ error: parsed.error }, { status: 400 });

	const rawId = typeof body.id === 'string' ? body.id.trim().toLowerCase() : '';
	const id = rawId || slugify(parsed.title).slice(0, 40);
	if (!isValidPlaylistId(id)) {
		return json(
			{ error: 'Slug must be lowercase letters, numbers and dashes (max 40)' },
			{ status: 400 }
		);
	}
	if (await getPlaylist(db, id)) {
		return json({ error: 'That slug is already used' }, { status: 409 });
	}

	await savePlaylist(db, { id, ...parsed }, false);
	return json({ ok: true, ...(await playlistAdminPayload(db)) });
};
