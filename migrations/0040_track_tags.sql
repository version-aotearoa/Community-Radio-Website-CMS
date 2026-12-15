-- Replace the single local_producer flag with a general tag list.
--
-- `tags` holds a comma-separated list of canonical ids from src/lib/trackTags.ts
-- (currently only `local`). Existing flags become the `local` tag; the old
-- column is dropped — code no longer reads or writes it.
ALTER TABLE track ADD COLUMN tags TEXT NOT NULL DEFAULT '';

UPDATE track SET tags = 'local' WHERE local_producer = 1;

ALTER TABLE track DROP COLUMN local_producer;
