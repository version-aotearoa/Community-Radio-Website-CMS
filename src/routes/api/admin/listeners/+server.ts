import { json } from '@sveltejs/kit';
import { AZURACAST_BASE, extractArtTrackId } from '$lib/azuracast';
import { isStaff } from '$lib/server/guard';
import { getEpisodeByReplayTrackId, zonedNow } from '$lib/server/shows';
import { PRESENCE_LIVE_WINDOW_S } from '$lib/presence';
import type { ListenerHour, ListenerStats, ReplayStat } from '$lib/listenerStats';
import type { RequestHandler } from './$types';

/** Station-calendar date `n` days before `date` (YYYY-MM-DD, UTC-safe). */
function shiftDay(date: string, days: number): string {
	const d = new Date(`${date}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

interface LiveRow {
	session_id: string;
	device_id: string | null;
	kind: string;
	broadcast_id: string | null;
	show_id: string | null;
	user_id: string | null;
	country: string | null;
	region: string | null;
	device: string | null;
}

export const GET: RequestHandler = async ({ locals, platform }) => {
	if (!isStaff(locals.user)) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	const db = platform!.env.DB;
	const now = Math.floor(Date.now() / 1000);
	const { date } = zonedNow();
	const weekAgo = shiftDay(date, -6);
	const dayAgo = shiftDay(date, -1);

	// ---- now ----
	const { results: liveRows } = await db
		.prepare(
			`SELECT session_id, device_id, kind, broadcast_id, show_id, user_id, country, region, device
			 FROM listener_session
			 WHERE last_seen >= ?`
		)
		.bind(now - PRESENCE_LIVE_WINDOW_S)
		.all<LiveRow>();
	const live = liveRows ?? [];

	const peopleSet = new Set<string>();
	const countryMap = new Map<string, { country: string | null; region: string | null; streams: number; people: Set<string> }>();
	const deviceMap = new Map<string, number>();
	const byKind: Record<string, number> = { live: 0, 're-air': 0, on_demand: 0 };
	let members = 0;

	for (const row of live) {
		const who = row.device_id ?? row.session_id;
		peopleSet.add(who);
		byKind[row.kind] = (byKind[row.kind] ?? 0) + 1;
		if (row.user_id) members += 1;

		const key = `${row.country ?? ''}|${row.region ?? ''}`;
		const geo = countryMap.get(key) ?? {
			country: row.country,
			region: row.region,
			streams: 0,
			people: new Set<string>()
		};
		geo.streams += 1;
		geo.people.add(who);
		countryMap.set(key, geo);

		const device = row.device ?? 'unknown';
		deviceMap.set(device, (deviceMap.get(device) ?? 0) + 1);
	}

	// ---- AzuraCast's own count + what is airing ----
	let server: { total: number; unique: number } | null = null;
	let airing: ListenerStats['airing'] = null;
	try {
		const res = await fetch(`${AZURACAST_BASE}/api/nowplaying`, {
			signal: AbortSignal.timeout(5000),
			headers: { accept: 'application/json' }
		});
		if (res.ok) {
			const station = ((await res.json()) as Array<Record<string, unknown>>)[0] ?? {};
			const listeners = (station.listeners ?? {}) as Record<string, unknown>;
			server = {
				total: typeof listeners.total === 'number' ? listeners.total : 0,
				unique: typeof listeners.unique === 'number' ? listeners.unique : 0
			};

			const live = (station.live ?? {}) as Record<string, unknown>;
			const np = (station.now_playing ?? {}) as Record<string, unknown>;
			const song = (np.song ?? {}) as Record<string, unknown>;

			if (live.is_live) {
				airing = {
					kind: 'live',
					title:
						typeof live.streamer_name === 'string' && live.streamer_name
							? live.streamer_name
							: 'Live DJ'
				};
			} else {
				const trackId = extractArtTrackId(typeof song.art === 'string' ? song.art : null);
				const episode = trackId ? await getEpisodeByReplayTrackId(db, trackId) : null;
				if (episode) {
					airing = {
						kind: 're-air',
						broadcastId: episode.id,
						showId: episode.showId,
						title: episode.title,
						showTitle: episode.showTitle
					};
				}
			}
		}
	} catch {
		server = null;
	}

	// ---- 7-day trend (peaks per day, unique sessions/people) ----
	const { results: peakRows } = await db
		.prepare(
			`SELECT substr(hour_key, 1, 10) AS day,
			        MAX(peak_streams) AS peak_streams,
			        MAX(peak_people) AS peak_people,
			        SUM(seconds) AS seconds
			 FROM listener_hour
			 WHERE substr(hour_key, 1, 10) >= ?
			 GROUP BY day
			 ORDER BY day`
		)
		.bind(weekAgo)
		.all<{ day: string; peak_streams: number; peak_people: number; seconds: number }>();

	const { results: seenRows } = await db
		.prepare(
			`SELECT day, COUNT(*) AS sessions, COUNT(DISTINCT device_id) AS people
			 FROM listener_seen
			 WHERE day >= ?
			 GROUP BY day`
		)
		.bind(weekAgo)
		.all<{ day: string; sessions: number; people: number }>();

	const dayMap = new Map<
		string,
		{ peakStreams: number; peakPeople: number; seconds: number; sessions: number; people: number }
	>();
	for (const row of peakRows ?? []) {
		dayMap.set(row.day, {
			peakStreams: row.peak_streams ?? 0,
			peakPeople: row.peak_people ?? 0,
			seconds: row.seconds ?? 0,
			sessions: 0,
			people: 0
		});
	}
	for (const row of seenRows ?? []) {
		const entry = dayMap.get(row.day) ?? {
			peakStreams: 0,
			peakPeople: 0,
			seconds: 0,
			sessions: 0,
			people: 0
		};
		entry.sessions = row.sessions ?? 0;
		entry.people = row.people ?? 0;
		dayMap.set(row.day, entry);
	}
	const days = [...dayMap.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([day, v]) => ({ day, ...v }));

	// ---- hourly series (48h) ----
	const { results: hourRows } = await db
		.prepare(
			`SELECT hour_key, kind, peak_streams, peak_people, seconds
			 FROM listener_hour
			 ORDER BY hour_key DESC
			 LIMIT 160`
		)
		.all<{ hour_key: string; kind: string; peak_streams: number; peak_people: number; seconds: number }>();
	const hours: ListenerHour[] = (hourRows ?? [])
		.reverse()
		.map((row) => ({
			hour: row.hour_key,
			kind: row.kind,
			peakStreams: row.peak_streams ?? 0,
			peakPeople: row.peak_people ?? 0,
			seconds: row.seconds ?? 0
		}));

	// ---- replay leaderboard ----
	const replayQuery = async (fromDay: string): Promise<ReplayStat[]> => {
		const { results } = await db
			.prepare(
				`SELECT r.broadcast_id, b.show_id, b.date,
				        COALESCE(NULLIF(b.title, ''), s.title) AS title,
				        s.title AS show_title,
				        SUM(CASE WHEN r.kind = 'on_demand' THEN r.seconds ELSE 0 END) AS on_demand_seconds,
				        SUM(CASE WHEN r.kind = 're-air' THEN r.seconds ELSE 0 END) AS reair_seconds,
				        MAX(r.peak_streams) AS peak,
				        (SELECT COUNT(*) FROM replay_play p
				         WHERE p.broadcast_id = r.broadcast_id AND p.day >= ?) AS plays
				 FROM replay_hour r
				 JOIN broadcast b ON b.id = r.broadcast_id
				 JOIN show s ON s.id = b.show_id
				 WHERE substr(r.hour_key, 1, 10) >= ?
				 GROUP BY r.broadcast_id, b.show_id, b.date, b.title, s.title
				 ORDER BY (SUM(r.seconds)) DESC
				 LIMIT 20`
			)
			.bind(fromDay, fromDay)
			.all<{
				broadcast_id: string;
				show_id: string;
				date: string;
				title: string;
				show_title: string;
				on_demand_seconds: number;
				reair_seconds: number;
				peak: number;
				plays: number;
			}>();
		return (results ?? []).map((row) => ({
			broadcastId: row.broadcast_id,
			showId: row.show_id,
			date: row.date,
			title: row.title,
			showTitle: row.show_title,
			onDemandSeconds: row.on_demand_seconds ?? 0,
			reairSeconds: row.reair_seconds ?? 0,
			peak: row.peak ?? 0,
			plays: row.plays ?? 0
		}));
	};

	const [dayReplays, weekReplays] = await Promise.all([replayQuery(dayAgo), replayQuery(weekAgo)]);

	const payload: ListenerStats = {
		now: {
			streams: live.length,
			people: peopleSet.size,
			members,
			byKind,
			byCountry: [...countryMap.values()]
				.map((g) => ({
					country: g.country,
					region: g.region,
					streams: g.streams,
					people: g.people.size
				}))
				.sort((a, b) => b.streams - a.streams),
			byDevice: [...deviceMap.entries()]
				.map(([device, streams]) => ({ device, streams }))
				.sort((a, b) => b.streams - a.streams)
		},
		server,
		airing,
		days,
		hours,
		replays: { day: dayReplays, week: weekReplays }
	};

	return json(payload, { headers: { 'cache-control': 'private, no-store' } });
};
