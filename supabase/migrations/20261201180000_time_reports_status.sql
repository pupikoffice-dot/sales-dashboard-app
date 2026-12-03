-- Time reports page: one row per file with the newest file time and the newest load time the sync has seen.
-- Reads the existing data-health table source_file_observations (written by every sync run); no new table.
-- file_saved_at  = modified_at of the file at the latest sync run that saw it
-- loaded_at      = latest sync run in which rows were loaded from the file (rows_loaded not null)
-- saves_30d      = how many different file times were seen in the last 30 days (= how often the file really changes)
-- Same access rule as the data-health page: super admins and admins.
create or replace function public.time_reports_status(p_files text[])
returns table (
  file_name      text,
  file_saved_at  timestamptz,
  last_seen_at   timestamptz,
  loaded_at      timestamptz,
  rows_loaded    integer,
  saves_30d      integer
)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.can_see_data_health() then
    raise exception 'not allowed';
  end if;
  return query
  select f.name,
         latest.modified_at,
         latest.observed_at,
         loaded.observed_at,
         loaded.rows_loaded,
         coalesce(cnt.n, 0)::integer
  from unnest(p_files) as f(name)
  left join lateral (
    select o.modified_at, o.observed_at from public.source_file_observations o
    where o.file_name = f.name order by o.observed_at desc limit 1
  ) latest on true
  left join lateral (
    select o.observed_at, o.rows_loaded from public.source_file_observations o
    where o.file_name = f.name and o.rows_loaded is not null order by o.observed_at desc limit 1
  ) loaded on true
  left join lateral (
    select count(distinct o.modified_at) as n from public.source_file_observations o
    where o.file_name = f.name and o.observed_at > now() - interval '30 days' and o.modified_at is not null
  ) cnt on true;
end $$;
revoke all on function public.time_reports_status(text[]) from public, anon;
grant execute on function public.time_reports_status(text[]) to authenticated;
