-- Track the private WIP that originated a public submission.
-- Keep the WIP intact while the submission is pending/rejected, and remove it
-- only after an administrator approves the submission for publication.
alter table public.levels
  add column if not exists source_wip_id text;
