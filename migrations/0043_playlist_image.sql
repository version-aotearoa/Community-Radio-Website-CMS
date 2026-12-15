-- Cover image for a playlist (stored in R2 under playlist-cover/<id>), used for
-- link share previews and shown at the top of the playlist page.
-- Value is the versioned public path (/playlists/cover/<id>?v=<epoch>) or NULL.
ALTER TABLE playlist ADD COLUMN image TEXT;
