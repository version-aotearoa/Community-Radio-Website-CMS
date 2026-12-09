-- Resolve a replay to its episode without parsing URLs at read time.
--
-- AzuraCast identifies a recording by a 24-hex track id, which appears both in
-- the on-demand download URL we store (`broadcast.replay_url`) and in the art
-- URL the live stream reports while a recording is re-airing. Keeping the id in
-- its own column lets /api/live and the listener stats join straight to the
-- episode (`idx_broadcast_replay_track`).
ALTER TABLE broadcast ADD COLUMN replay_track_id TEXT;

-- Backfill existing rows. `instr` keeps this host-agnostic: pasted replay URLs
-- are stored verbatim and may point at an older AzuraCast instance.
UPDATE broadcast
SET replay_track_id = substr(replay_url, instr(replay_url, '/ondemand/download/') + 18, 24)
WHERE replay_url IS NOT NULL
	AND instr(replay_url, '/ondemand/download/') > 0
	AND length(substr(replay_url, instr(replay_url, '/ondemand/download/') + 18, 24)) = 24;

CREATE INDEX IF NOT EXISTS idx_broadcast_replay_track ON broadcast (replay_track_id);
