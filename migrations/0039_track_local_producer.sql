-- Mark a track as by a local (Aotearoa/NZ) producer. Set from the tracklist
-- editor, surfaced as a "Local" marker on the public tracklist and as a
-- filter in the episode search. Defaults to 0 so existing rows stay unmarked.
ALTER TABLE track ADD COLUMN local_producer INTEGER NOT NULL DEFAULT 0;
