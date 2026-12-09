import { json } from '@sveltejs/kit';
import { getEpisodeByReplayTrackId, zonedNow } from '$lib/server/shows';
import {
	PRESENCE_KINDS,
	PRESENCE_LIVE_WINDOW_S,
	PRESENCE_MAX_CREDIT_S,
	PRESENCE_MIN_GAP_S,
	type PresenceKind
} from '$lib/presence';
import type { RequestHandler } from './$types';

/**
 * Listener presence heartbeat.
 *
 * Public (anonymous listening must count) but same-origin only. Each beat
 * upserts one session row and folds the credited time into the hourly,
 * per-episode and per-country rollups, so `listener_session` can be pruned
 * without losing history.
 *
 * A final beat with `playing: false` credits the tail of the listen (from the
 * playhead for recordings, from the clock for live) and then deletes the row,
 * so a closed tab disappears from "now" immediately.
 *
 * Privacy: no IP or user agent is stored. Cloudflare supplies country/region,
 * and the agent is reduced to a device class.
 */

const SESSION_RE = /^[A-Za-z0-9_-]{8,64}$/;
const RECORDING_RE = /^[0-9a-f]{24}$/i;

function noContent(): Response {
	return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

function bad(status = 400, error = 'Bad request'): Response {
	return json({ error }, { status, headers: { 'cache-control': 'no-store' } });
}

function deviceClass(ua: string): 'mobile' | 'tablet' | 'desktop' {
	if (/ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return 'tablet';
	if (/mobile|iphone|ipod|android/i.test(ua)) return 'mobile';
	return 'desktop';
}

export const POST: RequestHandler = async ({ request, platform, locals, url }) => {
	// Same-origin only. `Origin` is absent on some non-browser clients, which is
	// fine — those requests still have to guess a valid session id to matter.
	const origin = request.headers.get('origin');
	if (origin && origin !== url.origin) return bad(403, 'Forbidden');

	let body: Record<string, unknown>;
	try {
		const text = await request.text();
		if (text.length > 1024) return bad(413, 'Too large');
		body = JSON.parse(text) as Record<string, unknown>;
	} catch {
		return bad(400, 'Bad request');
	}

	const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
	if (!SESSION_RE.test(sessionId)) return bad(400, 'Bad session');

	const playing = body.playing === true;
	const db = platform!.env.DB;
	const now = Math.floor(Date.now() / 1000);

	const kind: PresenceKind =
		typeof body.kind === 'string' && (PRESENCE_KINDS as readonly string[]).includes(body.kind)
			? (body.kind as PresenceKind)
			: 'live';

	const deviceId =
		typeof body.deviceId === 'string' && SESSION_RE.test(body.deviceId) ? body.deviceId : null;

	let broadcastId =
		typeof body.broadcastId === 'string' && body.broadcastId.length <= 128
			? body.broadcastId
			: null;

	const recordingId =
		typeof body.recordingId === 'string' && RECORDING_RE.test(body.recordingId)
			? body.recordingId.toLowerCase()
			: null;

	const position =
		typeof body.position === 'number' && Number.isFinite(body.position) && body.position >= 0
			? body.position
			: null;

	// Resolve the episode: a client that knows it sends broadcastId, otherwise
	// the recording id maps through broadcast.replay_track_id.
	let showId: string | null = null;
	if (broadcastId) {
		const row = await db
			.prepare('SELECT show_id FROM broadcast WHERE id = ? LIMIT 1')
			.bind(broadcastId)
			.first<{ show_id: string }>();
		if (!row) broadcastId = null;
		else showId = row.show_id;
	} else if (recordingId) {
		const episode = await getEpisodeByReplayTrackId(db, recordingId);
		if (episode) {
			broadcastId = episode.id;
			showId = episode.showId;
		}
	}

	const existing = await db
		.prepare(
			'SELECT last_seen, position FROM listener_session WHERE session_id = ? LIMIT 1'
		)
		.bind(sessionId)
		.first<{ last_seen: number; position: number | null }>();

	// A row older than the live window is a new listen, not a continuation: its
	// stored playhead/last_seen must not credit the gap (a resumed tab would
	// otherwise bank minutes for time it spent closed).
	const stale = existing ? now - existing.last_seen > PRESENCE_LIVE_WINDOW_S : false;
	const previous = stale ? null : existing;

	// Live beats can be spammed; recordings cannot (their credit comes from the
	// playhead), and a pause checkpoint often lands seconds after a beat.
	if (playing && kind !== 'on_demand' && previous && now - previous.last_seen < PRESENCE_MIN_GAP_S) {
		return noContent();
	}

	let credit = 0;
	if (kind === 'on_demand') {
		if (position !== null && previous?.position != null) {
			const delta = position - previous.position;
			// Credit the playhead's progress but never more than the wall clock
			// allows: a forward scrub is not listening time.
			const wall = Math.max(0, now - previous.last_seen) + 5;
			if (delta > 0) credit = Math.round(Math.min(delta, wall, PRESENCE_MAX_CREDIT_S));
		}
	} else if (previous) {
		credit = Math.min(PRESENCE_MAX_CREDIT_S, Math.max(0, Math.round(now - previous.last_seen)));
	}

	const cf = platform?.cf;
	const rawCountry: string | undefined = cf?.country;
	const country = rawCountry && rawCountry !== 'XX' ? rawCountry : null;
	const region = cf?.region ?? null;
	const colo = cf?.colo ?? null;

	const { date, minutes } = zonedNow();
	const hourKey = `${date}T${String(Math.floor(minutes / 60)).padStart(2, '0')}`;
	const day = date;

	// ---- rollups (shared by the live beat and the final stop beat) ----
	const rollup = async (peaks: { streams: number; people: number }) => {
		if (credit > 0 || peaks.streams > 0) {
			await db
				.prepare(
					`INSERT INTO listener_hour (hour_key, kind, peak_streams, peak_people, seconds)
					 VALUES (?, ?, ?, ?, ?)
					 ON CONFLICT(hour_key, kind) DO UPDATE SET
					   peak_streams = MAX(listener_hour.peak_streams, excluded.peak_streams),
					   peak_people = MAX(listener_hour.peak_people, excluded.peak_people),
					   seconds = listener_hour.seconds + excluded.seconds`
				)
				.bind(hourKey, kind, peaks.streams, peaks.people, credit)
				.run();

			if (broadcastId) {
				await db
					.prepare(
						`INSERT INTO replay_hour (hour_key, broadcast_id, kind, peak_streams, seconds)
						 VALUES (?, ?, ?, ?, ?)
						 ON CONFLICT(hour_key, broadcast_id, kind) DO UPDATE SET
						   peak_streams = MAX(replay_hour.peak_streams, excluded.peak_streams),
						   seconds = replay_hour.seconds + excluded.seconds`
					)
					.bind(hourKey, broadcastId, kind, peaks.streams, credit)
					.run();
			}

			if (country && credit > 0) {
				await db
					.prepare(
						`INSERT INTO geo_hour (hour_key, country, region, seconds) VALUES (?, ?, ?, ?)
						 ON CONFLICT(hour_key, country, region) DO UPDATE SET
						   seconds = geo_hour.seconds + excluded.seconds`
					)
					.bind(hourKey, country, region ?? '', credit)
					.run();
			}
		}

		// A play counts once the episode is attached, even for a very short listen.
		if (broadcastId) {
			await db
				.prepare(
					`INSERT OR IGNORE INTO replay_play (day, broadcast_id, session_id) VALUES (?, ?, ?)`
				)
				.bind(day, broadcastId, sessionId)
				.run();
		}

		await db
			.prepare(
				`INSERT OR IGNORE INTO listener_seen (day, kind, session_id, device_id) VALUES (?, ?, ?, ?)`
			)
			.bind(day, kind, sessionId, deviceId)
			.run();
	};

	if (!playing) {
		await rollup({ streams: 0, people: 0 });
		await db.prepare('DELETE FROM listener_session WHERE session_id = ?').bind(sessionId).run();
		return noContent();
	}

	const device = deviceClass(request.headers.get('user-agent') ?? '');
	const userId = locals.user?.id ?? null;

	await db
		.prepare(
			`INSERT INTO listener_session
			   (session_id, device_id, kind, broadcast_id, show_id, user_id, country, region, colo, device, position, first_seen, last_seen, seconds)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT(session_id) DO UPDATE SET
			   device_id = excluded.device_id,
			   kind = excluded.kind,
			   broadcast_id = excluded.broadcast_id,
			   show_id = excluded.show_id,
			   user_id = excluded.user_id,
			   country = excluded.country,
			   region = excluded.region,
			   colo = excluded.colo,
			   device = excluded.device,
			   position = excluded.position,
			   last_seen = excluded.last_seen,
			   seconds = listener_session.seconds + excluded.seconds`
		)
		.bind(
			sessionId,
			deviceId,
			kind,
			broadcastId,
			showId,
			userId,
			country,
			region,
			colo,
			device,
			position,
			now,
			now,
			credit
		)
		.run();

	// Hourly peak for this kind (streams = tabs, people = devices).
	const peak = await db
		.prepare(
			`SELECT COUNT(*) AS streams, COUNT(DISTINCT device_id) AS people
			 FROM listener_session
			 WHERE kind = ? AND last_seen >= ?`
		)
		.bind(kind, now - PRESENCE_LIVE_WINDOW_S)
		.first<{ streams: number; people: number }>();

	await rollup({ streams: peak?.streams ?? 0, people: peak?.people ?? 0 });

	// Occasional cleanup: sessions are only needed while listening.
	if (Math.random() < 0.02) {
		await db
			.prepare('DELETE FROM listener_session WHERE last_seen < ?')
			.bind(now - 86_400)
			.run();
	}

	return noContent();
};
