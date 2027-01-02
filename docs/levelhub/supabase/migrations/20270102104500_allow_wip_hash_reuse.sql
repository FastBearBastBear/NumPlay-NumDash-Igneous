-- Private WIP files may share content hashes with their later moderation submissions.
-- Keep duplicate protection across pending, published, and rejected submissions.
DROP INDEX IF EXISTS public.levels_file_hash_key;
CREATE UNIQUE INDEX levels_file_hash_key
  ON public.levels (file_hash)
  WHERE file_hash IS NOT NULL AND status <> 'wip';
