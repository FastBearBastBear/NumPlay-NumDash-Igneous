-- Persist the private NumDash Port-rendered preview alongside each WIP.
alter table public.levels
  add column if not exists thumbnail_path text;
