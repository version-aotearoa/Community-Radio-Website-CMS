export const AZURACAST_BASE = 'https://stream.versionradio.live';
/**
 * Public media hostname for playback (a Cloudflare-proxied tunnel to the same
 * AzuraCast origin). Native HLS uses this: iOS can't run hls.js, and the direct
 * NZ → Amsterdam origin path is too slow for the stream bitrate. Forks that
 * point AZURACAST_BASE elsewhere fall back to it automatically.
 */
export const AZURACAST_MEDIA_BASE =
	AZURACAST_BASE === 'https://stream.versionradio.live'
		? 'https://media.versionradio.live'
		: AZURACAST_BASE;
export const AZURACAST_STATION_ID = '1';
export const AZURACAST_STATION_SHORTCODE = 'version_radio';

const TRACK_ID_RE = /^[0-9a-f]{24}$/i;
const DOWNLOAD_RE = /\/api\/station\/[\w-]+\/ondemand\/download\/([0-9a-f]{24})\b/i;

/**
 * Cache-busting suffix for proxied artwork. AzuraCast answers a missing art id
 * with a redirect to a generic placeholder, and the /media proxy caches for a
 * year — an id first requested through the wrong host would keep the
 * placeholder forever. Bumping this abandons those poisoned cache keys.
 */
const MEDIA_ART_VERSION = '3';

/** Last-resort show artwork when a show has no image or DJ avatar. */
export const GENERAL_SHOW_IMAGE = '/og-image.jpg';

/** Pull a 24-hex track id out of a bare id or an on-demand download link. */
export function extractReplayTrackId(input: string): string | null {
	const id = input.trim();
	if (TRACK_ID_RE.test(id)) return id.toLowerCase();
	const m = id.match(DOWNLOAD_RE);
	return m ? m[1].toLowerCase() : null;
}

/** Canonical public play URL for an on-demand recording. */
export function replayPlayUrl(trackId: string): string {
	return `${AZURACAST_BASE}/api/station/${AZURACAST_STATION_ID}/ondemand/download/${trackId}`;
}

/**
 * Same-origin playback URL for AzuraCast media.
 *
 * The AzuraCast origin is far from the audience (Amsterdam while the station is
 * in NZ), and the direct route can be slower than the stream's own bitrate. The
 * /api/stream Worker reaches the origin over Cloudflare's backbone — measured
 * several times faster — so the media element loads through it.
 *
 * Keep the original URL for identity/comparisons (resume state, "is this mine"
 * checks, share links); only hand this to `<audio>` / hls.js.
 */
export function proxiedMediaUrl(url: string | null | undefined): string | null {
	const value = (url ?? '').trim();
	if (!value) return null;
	if (value.startsWith(`${AZURACAST_BASE}/`)) {
		return `/api/stream${value.slice(AZURACAST_BASE.length)}`;
	}
	return value;
}

/** Deterministic short hash (FNV-1a, 8 hex). Same on client and server. */
export function artUrlHash(url: string): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < url.length; i++) {
		hash ^= url.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
}

/** True when `url` is already served by our /media proxy/CDN. */
function isMediaPath(url: string): boolean {
	try {
		return new URL(url, 'https://versionradio.live').pathname.startsWith('/media/');
	} catch {
		return false;
	}
}

/** True when `url` lives on the AzuraCast instance we proxy art and replay from. */
function isCurrentAzuraCastInstance(url: string): boolean {
	try {
		return new URL(url).origin === new URL(AZURACAST_BASE).origin;
	} catch {
		return false;
	}
}

/**
 * Stored artwork can predate a server move (e.g. the old stream.version.nz
 * host). Rewrite only that known legacy host onto the current AzuraCast base;
 * leave arbitrary external artwork URLs untouched.
 */
export function normalizeAzuraCastArtUrl(url: string): string {
	try {
		const parsed = new URL(url);
		if (parsed.hostname === 'stream.version.nz') {
			const base = new URL(AZURACAST_BASE);
			parsed.protocol = base.protocol;
			parsed.host = base.host;
		}
		return parsed.href;
	} catch {
		return url;
	}
}

/**
 * Served image URL for a broadcast tile, in precedence order:
 *
 * 1. `b.art` — the explicit episode artwork URL
 *    - a /media path -> used as-is (already CDN-cached)
 *    - any other URL -> proxied + cached via
 *      /media/ep/<broadcastId>/<urlhash>.jpg (hash busts the cache on change)
 * 2. The recording's own artwork — but only when `replay_url` points at the
 *    AzuraCast instance we proxy art from. A track id only resolves on the
 *    instance that issued it; after a server move the same id answers with a
 *    different recording's art (HTTP 200, so nothing errors) or with the
 *    station fallback. Foreign-host replays skip this step and land on the
 *    show image instead.
 *
 * A recording with no custom artwork is detected downstream, not here: AzuraCast
 * redirects an artless id to the station album-art placeholder and the /media
 * proxy turns that into a 404, so `artOnError` walks on to the show image.
 */
export function episodeArtUrl(
	broadcastId: string | null | undefined,
	b: { art?: string | null; replay_url?: string | null }
): string | null {
	const art = b.art?.trim();
	if (art) {
		if (isMediaPath(art)) return art;
		if (broadcastId) return `/media/ep/${broadcastId}/${artUrlHash(art)}.jpg`;
		return art;
	}

	const replay = b.replay_url?.trim();
	if (!replay || !isCurrentAzuraCastInstance(replay)) return null;
	const id = extractReplayTrackId(replay);
	return id ? `/media/${id}.jpg?v=${MEDIA_ART_VERSION}` : null;
}

export interface EpisodeArtFallback {
	image?: string | null;
	dj_image?: string | null;
}

/**
 * Episode artwork, preferring the most specific artwork available:
 * explicit episode override, else the recording's own art (current instance
 * only), else the show's curated image, else the DJ avatar, else the general
 * show image. Never null, so renderers don't have to carry a last-resort
 * branch of their own.
 */
export function episodeArtOrDefault(
	broadcastId: string | null | undefined,
	b: { art?: string | null; replay_url?: string | null },
	show?: EpisodeArtFallback | null
): string {
	const own = episodeArtUrl(broadcastId, b);
	return own ?? show?.image ?? show?.dj_image ?? GENERAL_SHOW_IMAGE;
}

const ART_FILE_RE = /([0-9a-f]{24}(?:-\d+)?)\.(?:jpg|jpeg|png|webp|avif)$/i;
/** AzuraCast art URL: `/art/<24-hex>[-<cache-buster>].jpg` (query optional). */
const ART_TRACK_RE = /\/art\/([0-9a-f]{24})(?:-\d+)?\.(?:jpg|jpeg|png|webp|avif)(?:[?#].*)?$/i;

/**
 * 24-hex track id embedded in an AzuraCast art URL (`/art/<id>-<ts>.jpg`).
 * The live stream reports the art of whatever recording is playing, so this is
 * how a re-air is matched to the episode it is replaying.
 */
export function extractArtTrackId(url: string | null | undefined): string | null {
	const m = (url ?? '').trim().match(ART_TRACK_RE);
	return m ? m[1].toLowerCase() : null;
}

/**
 * Convert a full AzuraCast art URL (e.g. the nowplaying `song.art`) to the
 * proxied /media path. Falls back to the raw URL if no art id can be extracted.
 */
export function proxiedArtFromUrl(url: string | null | undefined): string | null {
	if (!url) return null;
	const m = url.trim().match(ART_FILE_RE);
	return m ? `/media/${m[1]}.jpg?v=${MEDIA_ART_VERSION}` : url;
}
