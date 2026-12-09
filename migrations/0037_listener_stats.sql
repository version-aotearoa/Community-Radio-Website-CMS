-- Website listening presence + rollups (see /api/presence + /studio?tab=listeners).
--
-- `listener_session` is the live state: one row per playing tab, refreshed every
-- 60s and expired after 24h. Everything the admin tab needs historically is
-- rolled up as it arrives (hourly peaks/seconds, per-episode seconds and plays,
-- per-country seconds) so sessions can be pruned without losing history.
--
-- No IP addresses are stored: Cloudflare gives us country/region/colo, and the
-- raw user agent is reduced to a device class before it reaches the DB.
CREATE TABLE IF NOT EXISTS listener_session (
	session_id TEXT PRIMARY KEY NOT NULL,
	/** Random per-browser UUID (localStorage) — "people" as opposed to tabs. */
	device_id TEXT,
	/** live | re-air | on_demand */
	kind TEXT NOT NULL,
	/** Resolved episode, when the playback maps to one. */
	broadcast_id TEXT,
	show_id TEXT,
	user_id TEXT,
	country TEXT,
	region TEXT,
	colo TEXT,
	/** mobile | tablet | desktop */
	device TEXT,
	/** Last reported playhead (on-demand), used to credit only real progress. */
	position REAL,
	first_seen INTEGER NOT NULL,
	last_seen INTEGER NOT NULL,
	seconds INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_listener_session_last_seen ON listener_session (last_seen);
CREATE INDEX IF NOT EXISTS idx_listener_session_kind_last_seen ON listener_session (kind, last_seen);
CREATE INDEX IF NOT EXISTS idx_listener_session_device ON listener_session (device_id);

-- Hourly audience trend, per kind. Keys are Pacific/Auckland wall-clock.
CREATE TABLE IF NOT EXISTS listener_hour (
	hour_key TEXT NOT NULL,
	kind TEXT NOT NULL,
	peak_streams INTEGER NOT NULL DEFAULT 0,
	peak_people INTEGER NOT NULL DEFAULT 0,
	seconds INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (hour_key, kind)
);

-- Per-episode listening, split by how it was heard (on-demand vs re-air).
CREATE TABLE IF NOT EXISTS replay_hour (
	hour_key TEXT NOT NULL,
	broadcast_id TEXT NOT NULL,
	kind TEXT NOT NULL,
	peak_streams INTEGER NOT NULL DEFAULT 0,
	seconds INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (hour_key, broadcast_id, kind)
);

-- One row per session that listened to an episode on a given day → play count.
CREATE TABLE IF NOT EXISTS replay_play (
	day TEXT NOT NULL,
	broadcast_id TEXT NOT NULL,
	session_id TEXT NOT NULL,
	PRIMARY KEY (day, broadcast_id, session_id)
);

-- Where listeners are, historically (country + region from Cloudflare).
CREATE TABLE IF NOT EXISTS geo_hour (
	hour_key TEXT NOT NULL,
	country TEXT NOT NULL,
	region TEXT NOT NULL,
	seconds INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (hour_key, country, region)
);

-- Unique sessions/people per day, per kind (distinct from hourly peaks).
CREATE TABLE IF NOT EXISTS listener_seen (
	day TEXT NOT NULL,
	kind TEXT NOT NULL,
	session_id TEXT NOT NULL,
	device_id TEXT,
	PRIMARY KEY (day, kind, session_id)
);

CREATE INDEX IF NOT EXISTS idx_replay_hour_broadcast ON replay_hour (broadcast_id, hour_key);
CREATE INDEX IF NOT EXISTS idx_listener_hour_kind ON listener_hour (kind, hour_key);
