-- Requested star ratings are optional for both private WIPs and public submissions.
alter table public.levels
  alter column requested_stars drop not null;
