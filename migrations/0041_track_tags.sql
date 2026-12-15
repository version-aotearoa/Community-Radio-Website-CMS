-- Studio-managed track tag vocabulary (was a code constant).
--
-- Ids are immutable slugs stored in track.tags / CSV exports; labels are what
-- the editor dropdown and public chips show. Renaming changes only the label.
CREATE TABLE IF NOT EXISTS track_tag (
	id TEXT PRIMARY KEY NOT NULL,
	label TEXT NOT NULL,
	position INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

INSERT OR IGNORE INTO track_tag (id, label, position) VALUES ('local', 'Local', 0);
