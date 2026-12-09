-- Repair broadcast.replay_track_id from replay_url.
--
-- 0036 used `instr(replay_url, '/ondemand/download/') + 18`, but that prefix is
-- 19 characters, so every backfilled id started on the trailing slash and lost
-- its last hex digit (`/8d284ff0be9bfab3266ed63` instead of
-- `8d284ff0be9bfab3266ed63e`). Nothing could match, so re-air episode links and
-- re-air episode stats silently fell back to the show.
--
-- Rows written by the app after 0036 are already correct
-- (extractReplayTrackId); re-deriving them here is a no-op.
UPDATE broadcast
SET replay_track_id = substr(replay_url, instr(replay_url, '/ondemand/download/') + 19, 24)
WHERE replay_url IS NOT NULL
	AND instr(replay_url, '/ondemand/download/') > 0
	AND length(substr(replay_url, instr(replay_url, '/ondemand/download/') + 19, 24)) = 24
	AND substr(replay_url, instr(replay_url, '/ondemand/download/') + 19, 24)
		NOT GLOB '*[^0-9a-fA-F]*';
