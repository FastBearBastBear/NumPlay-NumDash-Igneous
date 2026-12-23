-- NumDash Level Hub: Supabase foundation
-- Run this in the Supabase SQL Editor for a new project.
-- Keep this migration in source control; never add service-role keys here.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.levels (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  creator_name text not null default '' check (char_length(creator_name) <= 48),
  description text not null default '' check (char_length(description) <= 2000),
  storage_path text not null unique,
  file_format text not null check (file_format in ('NDL1','NDL2','NDL3','NDL4')),
  file_size_bytes integer not null check (file_size_bytes > 0 and file_size_bytes <= 1048576),
  requested_stars smallint not null default 0 check (requested_stars between 0 and 10),
  status text not null default 'pending' check (status in ('pending','published','rejected')),
  official_stars smallint check (official_stars between 1 and 10),
  rated_by uuid references auth.users(id),
  rated_at timestamptz,
  rejection_reason text not null default '' check (char_length(rejection_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint levels_rating_consistency check (
    (official_stars is null and rated_by is null and rated_at is null)
    or
    (official_stars is not null and rated_by is not null and rated_at is not null)
  ),
  constraint levels_storage_owner_path check (storage_path like owner_id::text || '/%')
);

create index if not exists levels_public_created_idx
  on public.levels (created_at desc) where status = 'published';
create index if not exists levels_owner_created_idx
  on public.levels (owner_id, created_at desc);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at before update on public.profiles
for each row execute function public.touch_updated_at();

drop trigger if exists levels_touch_updated_at on public.levels;
create trigger levels_touch_updated_at before update on public.levels
for each row execute function public.touch_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (display_name) on public.profiles to authenticated;
alter table public.app_admins enable row level security;
alter table public.levels enable row level security;

-- SECURITY DEFINER helper lets RLS check the private admin roster without
-- granting clients direct access to that table.
create or replace function public.is_levelhub_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_levelhub_admin() from public, anon;
grant execute on function public.is_levelhub_admin() to authenticated;

-- Users can read their own profile and update only their display name.
drop policy if exists "profile read own" on public.profiles;
create policy "profile read own" on public.profiles
for select to authenticated using (id = (select auth.uid()));
drop policy if exists "profile update own" on public.profiles;
create policy "profile update own" on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- The admin roster is deliberately not directly readable or writable by clients.
revoke all on public.app_admins from anon, authenticated;

-- Public users can see published levels. Owners can see all of their own submissions.
drop policy if exists "published levels readable" on public.levels;
create policy "published levels readable" on public.levels
for select to anon, authenticated using (
  status = 'published' or owner_id = (select auth.uid())
);

-- Admins can inspect the moderation queue; membership is checked against the private roster.
drop policy if exists "admins read all levels" on public.levels;
create policy "admins read all levels" on public.levels
for select to authenticated using (
  (select public.is_levelhub_admin())
);

-- The browser can create only pending submissions belonging to the signed-in user.
drop policy if exists "owners submit levels" on public.levels;
create policy "owners submit levels" on public.levels
for insert to authenticated with check (
  owner_id = (select auth.uid())
  and status = 'pending'
  and official_stars is null
  and rated_by is null
  and rated_at is null
  and rejection_reason = ''
);

-- Owner edits are limited by column grants below and only allowed while not published.
drop policy if exists "owners edit own unpublished levels" on public.levels;
create policy "owners edit own unpublished levels" on public.levels
for update to authenticated using (
  owner_id = (select auth.uid()) and status in ('pending','rejected')
) with check (
  owner_id = (select auth.uid()) and status in ('pending','rejected')
);

drop policy if exists "owners delete own unpublished levels" on public.levels;
create policy "owners delete own unpublished levels" on public.levels
for delete to authenticated using (
  owner_id = (select auth.uid()) and status in ('pending','rejected')
);

-- Remove broad table writes, then grant only safe user-editable columns.
revoke insert, update, delete on public.levels from anon, authenticated;
grant select on public.levels to anon, authenticated;
grant insert (owner_id, name, creator_name, description, storage_path, file_format, file_size_bytes, requested_stars)
  on public.levels to authenticated;
grant update (name, creator_name, description, requested_stars)
  on public.levels to authenticated;
grant delete on public.levels to authenticated;

-- Only a rostered admin can set the official rating. Null clears a rating.
create or replace function public.admin_set_level_rating(
  p_level_id uuid,
  p_official_stars smallint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.app_admins a where a.user_id = auth.uid()
  ) then
    raise exception 'Administrator access required';
  end if;

  if p_official_stars is not null and p_official_stars not between 1 and 10 then
    raise exception 'Official stars must be between 1 and 10, or null to clear';
  end if;

  update public.levels
  set official_stars = p_official_stars,
      rated_by = case when p_official_stars is null then null else auth.uid() end,
      rated_at = case when p_official_stars is null then null else now() end
  where id = p_level_id;

  if not found then
    raise exception 'Level not found';
  end if;
end;
$$;

-- Admin moderation controls publication; a rejected submission can be resubmitted
-- by its owner after editing, but only an admin can publish it.
create or replace function public.admin_review_level(
  p_level_id uuid,
  p_status text,
  p_rejection_reason text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.app_admins a where a.user_id = auth.uid()
  ) then
    raise exception 'Administrator access required';
  end if;

  if p_status not in ('pending','published','rejected') then
    raise exception 'Invalid moderation status';
  end if;

  update public.levels
  set status = p_status,
      rejection_reason = case when p_status = 'rejected'
        then left(coalesce(p_rejection_reason, ''), 500) else '' end
  where id = p_level_id;

  if not found then
    raise exception 'Level not found';
  end if;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.admin_set_level_rating(uuid, smallint) from public, anon;
revoke all on function public.admin_review_level(uuid, text, text) from public, anon;
grant execute on function public.admin_set_level_rating(uuid, smallint) to authenticated;
grant execute on function public.admin_review_level(uuid, text, text) to authenticated;

-- Private bucket: the web client may upload/read/delete only within its own UID folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('levels', 'levels', false, 1048576, array['application/octet-stream'])
on conflict (id) do update set
  public = false,
  file_size_limit = 1048576,
  allowed_mime_types = array['application/octet-stream'];

drop policy if exists "level owner uploads own files" on storage.objects;
create policy "level owner uploads own files" on storage.objects
for insert to authenticated with check (
  bucket_id = 'levels'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "level owners read own files and public levels" on storage.objects;
create policy "level owners read own files and public levels" on storage.objects
for select to authenticated using (
  bucket_id = 'levels'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (
      select 1 from public.levels l
      where l.storage_path = storage.objects.name and l.status = 'published'
    )
  )
);

drop policy if exists "level owners delete own files" on storage.objects;
create policy "level owners delete own files" on storage.objects
for delete to authenticated using (
  bucket_id = 'levels'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);


-- Published files can be signed for download by anonymous visitors too.
drop policy if exists "public can read published level files" on storage.objects;
create policy "public can read published level files" on storage.objects
for select to anon using (
  bucket_id = 'levels'
  and exists (
    select 1 from public.levels l
    where l.storage_path = storage.objects.name and l.status = 'published'
  )
);
