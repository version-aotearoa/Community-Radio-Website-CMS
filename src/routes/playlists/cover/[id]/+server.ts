import { playlistCoverKey } from '$lib/server/playlists';
import type { RequestHandler } from './$types';

/**
 * Public cover image for a playlist (R2). Versioned in the URL (?v=…) so it can
 * be cached immutably — a re-upload changes the version.
 */
export const GET: RequestHandler = async ({ params, platform }) => {
	const object = await platform!.env.MEDIA.get(playlistCoverKey(params.id));
	if (!object) return new Response('Not found', { status: 404 });

	const headers = new Headers();
	object.writeHttpMetadata(headers);
	headers.set('etag', object.httpEtag);
	headers.set('cache-control', 'public, max-age=31536000, immutable');
	return new Response(object.body, { headers });
};
