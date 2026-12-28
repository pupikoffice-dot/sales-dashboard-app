-- Category rules, step 5: what the daily data-health email needs (service role only).
-- companies = companies that have rules; rows = items waiting for a category number; numbers = valid category numbers.
create or replace function public.data_health_category_inquiry()
returns jsonb
language sql stable security definer set search_path to 'public' set statement_timeout to '60s' as $$
  with cos as (select company from item_category_settings),
  inq as (
    select c.company, t.sku, t.name, t.qty, t.old_category
    from cos c cross join lateral cc_targets(c.company) t
    where t.bucket = 'inquiry'
  ),
  num as (
    select distinct on (company, code) company, code, name from item_category_numbers
    where company in (select company from cos) order by company, code, last_seen_at desc, name
  )
  select jsonb_build_object(
    'companies', coalesce((select jsonb_agg(company order by company) from cos), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('company', company, 'sku', sku, 'name', name, 'qty', qty, 'old', old_category)
              order by company, sku) from inq), '[]'::jsonb),
    'numbers', coalesce((select jsonb_agg(jsonb_build_object('company', company, 'code', code, 'name', name)
                 order by company, name, code) from num), '[]'::jsonb)
  );
$$;
revoke all on function public.data_health_category_inquiry() from public, anon, authenticated;
grant execute on function public.data_health_category_inquiry() to service_role;
