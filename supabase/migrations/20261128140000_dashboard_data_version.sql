-- A very cheap "did anything change?" token for the dashboard download, so the page can skip the full download
-- (13+ calls, 16 s of database time) when nothing it shows has changed since the copy saved on the device.
--
-- The token is a hash of:
--   * the write counters of every table the download reads (inserts, updates, deletes since the statistics were reset):
--     sales_lines, item_catalog, supplier_prefix, client_debt_lines, debt_meta, inventory, item_pricing,
--     item_pricing_admin, receipt_lines. Any data load, price/cost refresh or catalog edit moves a counter.
--   * the signed-in user's own access row (companies, agents, hidden years, flags): a permission change moves it.
--   * the text of the get_dashboard_* functions: a deploy that changes what the download returns moves it.
--   * when the database statistics were last reset: after a reset or a crash the counters restart, so the token changes.
-- It only ever errs towards "changed" (an upsert that rewrites the same values still counts), never towards "same".
-- The page also never trusts a token for more than a few hours (see loadFromSupabase.ts), so a missed signal is bounded.
-- Returns null when the user has no dashboard access.

create or replace function public.get_dashboard_data_version()
returns text
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare acc dashboard_user_access; counters text; funcs text; reset_at text;
begin
  acc := get_dashboard_access(auth.uid());
  if acc.user_id is null then return null; end if;

  select string_agg(c.relname || ':' || pg_stat_get_tuples_inserted(c.oid) || '/' || pg_stat_get_tuples_updated(c.oid)
                    || '/' || pg_stat_get_tuples_deleted(c.oid), ',' order by c.relname)
    into counters
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and c.relname in ('sales_lines', 'item_catalog', 'supplier_prefix', 'client_debt_lines', 'debt_meta', 'inventory',
                      'item_pricing', 'item_pricing_admin', 'receipt_lines');

  select string_agg(md5(p.prosrc), ',' order by p.proname, p.oid)
    into funcs
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname like 'get\_dashboard\_%';

  select coalesce(d.stats_reset::text, '') into reset_at from pg_stat_database d where d.datname = current_database();

  return md5(coalesce(counters, '') || '|' || coalesce(funcs, '') || '|' || coalesce(reset_at, '') || '|' || md5(to_jsonb(acc)::text));
end;
$function$;
revoke all on function public.get_dashboard_data_version() from public, anon;
grant execute on function public.get_dashboard_data_version() to authenticated;
