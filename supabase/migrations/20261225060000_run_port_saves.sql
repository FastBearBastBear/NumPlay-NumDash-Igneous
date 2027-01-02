-- Run Port per-account cloud save storage.
-- Applied to the hosted Supabase project for the Level Hub.
create table if not exists public.run_port_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  save_data jsonb not null default '{}'::jsonb,
  schema_version integer not null default 1 check (schema_version >= 1),
  updated_at timestamptz not null default now(),
  constraint run_port_save_is_object check (jsonb_typeof(save_data) = 'object'),
  constraint run_port_save_size check (pg_column_size(save_data) <= 262144)
);
alter table public.run_port_saves enable row level security;
drop policy if exists "Players can read their own Run Port save" on public.run_port_saves;
create policy "Players can read their own Run Port save"
  on public.run_port_saves for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Players can create their own Run Port save" on public.run_port_saves;
create policy "Players can create their own Run Port save"
  on public.run_port_saves for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "Players can update their own Run Port save" on public.run_port_saves;
create policy "Players can update their own Run Port save"
  on public.run_port_saves for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke all on table public.run_port_saves from anon;
revoke delete, references, trigger, truncate on table public.run_port_saves from authenticated;
grant select, insert, update on public.run_port_saves to authenticated;
