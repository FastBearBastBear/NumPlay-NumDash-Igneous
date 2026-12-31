-- Private WIPs share the existing owner-scoped level storage bucket and level metadata.
alter table public.levels drop constraint if exists levels_status_check;
alter table public.levels add constraint levels_status_check
  check (status = any (array['wip'::text,'pending'::text,'published'::text,'rejected'::text]));

alter table public.levels drop constraint if exists levels_file_format_check;
alter table public.levels add constraint levels_file_format_check
  check (file_format = any (array['NDL1'::text,'NDL2'::text,'NDL3'::text,'NDL4'::text,'NDL5'::text]));

drop policy if exists "owners submit levels" on public.levels;
create policy "owners submit levels" on public.levels for insert to authenticated
with check (
  owner_id = (select auth.uid())
  and status in ('pending','wip')
  and official_stars is null and rated_by is null and rated_at is null
  and rejection_reason = ''
);

-- WIPs are immutable drafts in this initial workflow. Owners can delete them;
-- they cannot promote or edit a WIP by directly changing its status.
drop policy if exists "owners edit own unpublished levels" on public.levels;
create policy "owners edit own unpublished levels" on public.levels for update to authenticated
using (owner_id = (select auth.uid()) and status in ('pending','rejected'))
with check (owner_id = (select auth.uid()) and status in ('pending','rejected'));
