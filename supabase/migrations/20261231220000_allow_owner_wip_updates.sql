-- Permit a user to edit only their own private WIP row while it remains a WIP.
-- This is required for WIP file replacement, thumbnail metadata, and optional star requests.
create policy "owners update own private wips"
on public.levels
for update
to authenticated
using (owner_id = (select auth.uid()) and status = 'wip')
with check (owner_id = (select auth.uid()) and status = 'wip');
