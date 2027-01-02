-- Preserve whether a pending WR/completion came from the NumDash calculator or Run Port.
-- The existing submit_level_record RPC continues to default to calculator for older clients.
create or replace function public.submit_level_record_with_source(
  p_level_id uuid,
  p_username text,
  p_percent integer,
  p_source text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  if p_source is null or p_source not in ('calculator','port') then
    raise exception 'Record source must be calculator or port.';
  end if;

  v_id := public.submit_level_record(p_level_id, p_username, p_percent);

  update public.level_records
     set source = p_source
   where id = v_id
     and submitted_by = auth.uid();

  if not found then
    raise exception 'Could not record the submission source.';
  end if;

  return v_id;
end;
$function$;

revoke execute on function public.submit_level_record_with_source(uuid,text,integer,text) from public, anon;
grant execute on function public.submit_level_record_with_source(uuid,text,integer,text) to authenticated;
