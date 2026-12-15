-- Tag-driven playlists: Studio-managed pages whose tracks are generated from
-- the Studio tag vocabulary (track_tag / track.tags). `sort` controls both the
-- list order and playback order: newest | oldest (by track.created_at, i.e.
-- date added to the site) or random (list stays newest-first, playback shuffles).
CREATE TABLE IF NOT EXISTS playlist (
	id TEXT PRIMARY KEY NOT NULL,          -- slug, e.g. 'local'
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	tags TEXT NOT NULL DEFAULT '',         -- comma-separated tag ids (any match)
	sort TEXT NOT NULL DEFAULT 'newest',
	published INTEGER NOT NULL DEFAULT 1,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
