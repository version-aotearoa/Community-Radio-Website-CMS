import { episodeArtOrDefault } from '$lib/azuracast';
import { isBandcampPageUrl } from '$lib/bandcamp';
import { parseTags, serializeTags } from '$lib/trackTags';
import { getTrackTags } from '$lib/server/trackTags';
import { broadcastEnded, todayStr, zonedNow } from '$lib/server/shows';

/** Studio-managed, tag-driven playlists (migrations/0042). */

export type PlaylistSort = 'newest' | 'oldest' | 'random';
export const PLAYLIST_SORTS: readonly PlaylistSort[] = ['newest', 'oldest', 'random'];

export function isPlaylistSort(value: unknown): value is PlaylistSort {
	return typeof value === 'string' && (PLAYLIST_SORTS as readonly string[]).includes(value);
}

const PLAYLIST_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function isValidPlaylistId(id: string): boolean {
	return PLAYLIST_ID_RE.test(id);
}

export interface PlaylistRow {
	id: string;
	title: string;
	description: string;
	tags: string;
	sort: PlaylistSort;
	published: number;
	/** Versioned public path (/playlists/cover/<id>?v=<epoch>) or null. */
	image: string | null;
	created_at: number;
	updated_at: number;
}

export interface PlaylistTrack {
	/** Track row id — the Bandcamp-queue item key. */
	id: string;
	title: string;
	artist: string;
	album: string;
	url: string;
	tags: string;
	mark_seconds: number | null;
	art: string;
	show_id: string;
	show_title: string;
	broadcast_id: string;
	broadcast_date: string;
	/** Bandcamp art id cached in D1 once the track stream is resolved. */
	stream_art_id: string | null;
}

export async function getPlaylists(db: D1Database): Promise<PlaylistRow[]> {
	const { results } = await db
		.prepare('SELECT * FROM playlist ORDER BY created_at DESC, title')
		.all<PlaylistRow>();
	return results ?? [];
}

export async function getPublishedPlaylists(db: D1Database): Promise<PlaylistRow[]> {
	const { results } = await db
		.prepare('SELECT * FROM playlist WHERE published = 1 ORDER BY created_at ASC, title')
		.all<PlaylistRow>();
	return results ?? [];
}

export async function getPlaylist(db: D1Database, id: string): Promise<PlaylistRow | null> {
	return (await db.prepare('SELECT * FROM playlist WHERE id = ?').bind(id).first<PlaylistRow>()) ?? null;
}

interface TrackJoinRow extends PlaylistTrack {
	show_image: string | null;
	dj_image: string | null;
	broadcast_art: string | null;
	replay_url: string | null;
	start_minutes: number;
	duration_minutes: number;
	position: number;
}

/**
 * Tracks of a playlist: matching any of its tags, public episodes only, and
 * only tracks that can actually be played as tracks (Bandcamp page URLs).
 * Order follows `playlist.sort` — newest/oldest by episode air date
 * (broadcast.date), tracklist order within an episode; random keeps the
 * newest-first list order (playback shuffles on the page).
 */
export async function getPlaylistTracks(
	db: D1Database,
	playlist: Pick<PlaylistRow, 'tags' | 'sort'>
): Promise<PlaylistTrack[]> {
	const tags = parseTags(playlist.tags);
	if (tags.length === 0) return [];

	const tagClause = tags.map(() => `(',' || t.tags || ',') LIKE ?`).join(' OR ');
	const order =
		playlist.sort === 'oldest'
			? 'b.date ASC, b.start_minutes ASC, t.position ASC'
			: 'b.date DESC, b.start_minutes ASC, t.position ASC';
	const { results } = await db
		.prepare(
			`SELECT t.id, t.title, t.artist, t.album, t.url, t.tags, t.mark_seconds,
			        t.stream_art_id, t.position,
			        s.id AS show_id, s.title AS show_title, s.image AS show_image, u.image AS dj_image,
			        b.id AS broadcast_id, b.date AS broadcast_date, b.start_minutes, b.duration_minutes,
			        b.art AS broadcast_art, b.replay_url
			 FROM track t
			 JOIN broadcast b ON b.id = t.broadcast_id
			 JOIN show s ON s.id = b.show_id
			 LEFT JOIN user u ON u.id = s.dj_id
			 WHERE s.active = 1 AND b.cancelled = 0 AND b.date <= ?
			   AND t.url IS NOT NULL
			   AND (${tagClause})
			 ORDER BY ${order}`
		)
		.bind(todayStr(), ...tags.map((tag) => `%,${tag},%`))
		.all<TrackJoinRow>();

	const now = zonedNow();
	return (results ?? [])
		.filter(
			(row) =>
				isBandcampPageUrl(row.url) &&
				broadcastEnded(now, {
					date: row.broadcast_date,
					start_minutes: row.start_minutes,
					duration_minutes: row.duration_minutes
				})
		)
		.map((row) => ({
			id: row.id,
			title: row.title,
			artist: row.artist,
			album: row.album,
			url: row.url,
			tags: row.tags,
			mark_seconds: row.mark_seconds,
			art: episodeArtOrDefault(
				row.broadcast_id,
				{ art: row.broadcast_art, replay_url: row.replay_url },
				{ image: row.show_image, dj_image: row.dj_image }
			),
			show_id: row.show_id,
			show_title: row.show_title,
			broadcast_id: row.broadcast_id,
			broadcast_date: row.broadcast_date,
			stream_art_id: row.stream_art_id ?? null
		}));
}

export interface PlaylistInput {
	id: string;
	title: string;
	description: string;
	tags: string;
	sort: PlaylistSort;
	published: boolean;
}

/** Create or update a playlist row. Returns false when an insert collided on id. */
export async function savePlaylist(
	db: D1Database,
	input: PlaylistInput,
	existing: boolean
): Promise<void> {
	const now = Math.floor(Date.now() / 1000);
	if (existing) {
		await db
			.prepare(
				`UPDATE playlist
				 SET title = ?, description = ?, tags = ?, sort = ?, published = ?, updated_at = ?
				 WHERE id = ?`
			)
			.bind(
				input.title,
				input.description,
				input.tags,
				input.sort,
				input.published ? 1 : 0,
				now,
				input.id
			)
			.run();
		return;
	}
	await db
		.prepare(
			`INSERT INTO playlist (id, title, description, tags, sort, published, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			input.id,
			input.title,
			input.description,
			input.tags,
			input.sort,
			input.published ? 1 : 0,
			now,
			now
		)
		.run();
}

export async function deletePlaylist(db: D1Database, id: string): Promise<boolean> {
	const res = await db.prepare('DELETE FROM playlist WHERE id = ?').bind(id).run();
	return (res.meta?.changes ?? 0) > 0;
}

/** Payload for the Studio Playlists tab: rows with derived counts + the tag vocabulary. */
export async function playlistAdminPayload(db: D1Database) {
	const [playlists, tags] = await Promise.all([getPlaylists(db), getTrackTags(db)]);
	const rows = await Promise.all(
		playlists.map(async (p) => ({
			id: p.id,
			title: p.title,
			description: p.description,
			tags: parseTags(p.tags),
			sort: p.sort,
			published: p.published === 1,
			image: p.image ?? null,
			count: (await getPlaylistTracks(db, p)).length
		}))
	);
	return { playlists: rows, tags: tags.map((t) => ({ id: t.id, label: t.label })) };
}

/** Shared field parsing for create and update. */
export async function parsePlaylistInput(
	db: D1Database,
	body: Record<string, unknown>
): Promise<
	| {
			ok: true;
			title: string;
			description: string;
			tags: string;
			sort: PlaylistSort;
			published: boolean;
	  }
	| { ok: false; error: string }
> {
	const title = typeof body.title === 'string' ? body.title.trim().slice(0, 80) : '';
	if (!title) return { ok: false, error: 'Title is required' };

	const allowed = (await getTrackTags(db)).map((t) => t.id);
	const tags = serializeTags(body.tags, allowed);
	if (!tags) return { ok: false, error: 'Pick at least one tag' };

	const sort: PlaylistSort = isPlaylistSort(body.sort) ? body.sort : 'newest';
	const description =
		typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '';
	const published = body.published === true || body.published === 1;

	return { ok: true, title, description, tags, sort, published };
}

/** Set or clear a playlist's cover image path. */
export async function setPlaylistImage(
	db: D1Database,
	id: string,
	image: string | null
): Promise<void> {
	await db
		.prepare('UPDATE playlist SET image = ?, updated_at = ? WHERE id = ?')
		.bind(image, Math.floor(Date.now() / 1000), id)
		.run();
}

/** R2 object key for a playlist's cover image. */
export function playlistCoverKey(id: string): string {
	return `playlist-cover/${id}`;
}
