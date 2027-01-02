ALTER TABLE public.calclist_entries
  ADD COLUMN IF NOT EXISTS thumbnail_position text NOT NULL DEFAULT '50% 50%';
