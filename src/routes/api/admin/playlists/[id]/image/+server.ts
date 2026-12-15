import { json } from '@sveltejs/kit';
import { isStaff } from '$lib/server/guard';
import {
	getPlaylist,
	playlistAdminPayload,
	playlistCoverKey,
	setPlaylistImage
} from '$lib/server/playlists';
import type { RequestHandler } from './$types';

const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Sniff the real image type from magic bytes — the content-type header is client-supplied. */
function sniffImageType(bytes: Uint8Array): string | null {
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return 'image/jpeg';
	}
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return 'image/png';
	}
	if (
		bytes.length >= 12 &&
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return 'image/webp';
	}
	return null;
}

/** Upload (or replace) a playlist's cover image — raw image body. */
export const POST: RequestHandler = async ({ request, params, locals, platform }) => {
	if (!isStaff(locals.user)) return json({ error: 'Forbidden' }, { status: 403 });
	const db = platform!.env.DB;
	const playlist = await getPlaylist(db, params.id);
	if (!playlist) return json({ error: 'Playlist not found' }, { status: 404 });

	const declared = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
	if (!ALLOWED_TYPES.has(declared)) {
		return json({ error: 'Send a JPEG, PNG or WebP image' }, { status: 400 });
	}
	const declaredLength = Number(request.headers.get('content-length') ?? '0');
	if (Number.isFinite(declaredLength) && declaredLength > MAX_BYTES) {
		return json({ error: 'Image must be 2 MB or smaller' }, { status: 413 });
	}

	const buffer = await request.arrayBuffer();
	if (buffer.byteLength > MAX_BYTES) {
		return json({ error: 'Image must be 2 MB or smaller' }, { status: 413 });
	}
	if (buffer.byteLength === 0) return json({ error: 'Empty upload' }, { status: 400 });

	const contentType = sniffImageType(new Uint8Array(buffer));
	if (!contentType) {
		return json({ error: 'That file is not a JPEG, PNG or WebP image' }, { status: 400 });
	}

	await platform!.env.MEDIA.put(playlistCoverKey(playlist.id), buffer, {
		httpMetadata: {
			contentType,
			cacheControl: 'public, max-age=31536000, immutable'
		}
	});

	const image = `/playlists/cover/${playlist.id}?v=${Math.floor(Date.now() / 1000)}`;
	await setPlaylistImage(db, playlist.id, image);
	return json({ ok: true, image, ...(await playlistAdminPayload(db)) });
};

/** Remove a playlist's cover image (object + column). */
export const DELETE: RequestHandler = async ({ params, locals, platform }) => {
	if (!isStaff(locals.user)) return json({ error: 'Forbidden' }, { status: 403 });
	const db = platform!.env.DB;
	const playlist = await getPlaylist(db, params.id);
	if (!playlist) return json({ error: 'Playlist not found' }, { status: 404 });

	await platform!.env.MEDIA.delete(playlistCoverKey(playlist.id));
	await setPlaylistImage(db, playlist.id, null);
	return json({ ok: true, image: null, ...(await playlistAdminPayload(db)) });
};
