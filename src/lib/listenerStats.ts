/** Shapes shared by /api/admin/listeners and the Studio listeners tab. */

export interface ListenerNow {
	/** Playing tabs. */
	streams: number;
	/** Distinct browsers (a person with two tabs counts once). */
	people: number;
	/** Sessions belonging to a signed-in account. */
	members: number;
	/** Streams per kind: live | re-air | on_demand. */
	byKind: Record<string, number>;
	byCountry: { country: string | null; region: string | null; streams: number; people: number }[];
	byDevice: { device: string | null; streams: number }[];
}

export interface ListenerDay {
	day: string;
	peakStreams: number;
	peakPeople: number;
	sessions: number;
	people: number;
	seconds: number;
}

export interface ListenerHour {
	hour: string;
	kind: string;
	peakStreams: number;
	peakPeople: number;
	seconds: number;
}

export interface ReplayStat {
	broadcastId: string;
	showId: string;
	date: string;
	/** Episode title when set, else the show title. */
	title: string;
	showTitle: string;
	onDemandSeconds: number;
	reairSeconds: number;
	peak: number;
	plays: number;
}

export interface ListenerStats {
	now: ListenerNow;
	/** AzuraCast's own count (apps, VLC and its recorder) — includes ffmpeg. */
	server: { total: number; unique: number } | null;
	airing: {
		kind: 'live' | 're-air';
		broadcastId?: string;
		showId?: string;
		title: string;
		showTitle?: string;
	} | null;
	days: ListenerDay[];
	hours: ListenerHour[];
	replays: { day: ReplayStat[]; week: ReplayStat[] };
}
