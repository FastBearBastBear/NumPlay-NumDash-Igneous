-- The Level Hub browser client creates private WIP rows and owners can
-- update/delete their own unpublished levels. RLS policies remain the
-- row-level boundary; this grant only supplies the table privileges needed
-- for those authenticated operations.
grant select, insert, update, delete on table public.levels to authenticated;
