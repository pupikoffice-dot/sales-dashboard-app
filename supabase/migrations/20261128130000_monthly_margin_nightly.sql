-- Monthly margin speed: compute the (year, month) net / cost / covered totals once a night instead of on every
-- Oversight and Monthly-data page open (get_monthly_margin took 2.8 s on average, 4.4 s when the database was busy,
-- and the Oversight page asks for it once per company at the same moment the main download runs).
--
--   monthly_margin_store   one row per company + year + month (all years; hidden years are filtered when it is read)
--   monthly_margin_runs    one row per company: which day the store holds, when it ran, how many rows, how long
--   monthly_margin_calc(company)      the calculation itself (the old body of get_monthly_margin, without the user rules)
--   refresh_monthly_margin(company)   recomputes one company (replaces its rows in one transaction)
--   get_monthly_margin(company, as)   same permission checks and same result shape as before; reads the stored rows when
--                                     they are for today, otherwise runs the live calculation (a missed night is slower, never wrong)
-- Nightly job 02:30 UTC, after the purchase-facts refresh (01:50) and the sellable-rate refresh (02:20) it follows.
-- purchase_facts itself is only rebuilt nightly, so the stored figures are as fresh as the live ones were, except for an
-- import cost or current cost that changes during the day (they show from the next night).

create table if not exists public.monthly_margin_store (
  company text    not null,
  year    integer not null,
  month   integer not null,
  net     numeric,
  cost    numeric,
  covered numeric,
  primary key (company, year, month)
);
alter table public.monthly_margin_store enable row level security;   -- no policies: internal, read by the security-definer function

create table if not exists public.monthly_margin_runs (
  company      text primary key,
  computed_for date not null,
  computed_at  timestamptz not null default now(),
  row_count    integer not null,
  seconds      numeric
);
alter table public.monthly_margin_runs enable row level security;

create or replace function public.monthly_margin_calc(p_company text)
returns table (year integer, month integer, net numeric, cost numeric, covered numeric)
language sql
stable
security definer
set search_path to 'public'
as $$
  with u as (select * from gm_unit_cost(p_company)),
  b as (
    select f.year::int as year, f.month::int as month, f.cash_sold - f.cash_returned as net,
           f.qty_sold - f.qty_returned as nq, u.unit_cost
    from purchase_facts f left join u on u.item_sku = f.item_sku and u.year = f.year
    where f.company = p_company
  )
  select b.year, b.month, sum(b.net), sum(b.nq * b.unit_cost), sum(b.net) filter (where b.unit_cost is not null)
  from b group by b.year, b.month;
$$;
revoke all on function public.monthly_margin_calc(text) from public, anon, authenticated;

create or replace function public.refresh_monthly_margin(p_company text, p_today date default current_date)
returns integer
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $function$
declare
  t0 timestamptz := clock_timestamp();
  n  integer;
begin
  delete from monthly_margin_store where company = p_company;
  insert into monthly_margin_store (company, year, month, net, cost, covered)
  select p_company, c.year, c.month, c.net, c.cost, c.covered from monthly_margin_calc(p_company) c;
  get diagnostics n = row_count;
  insert into monthly_margin_runs (company, computed_for, computed_at, row_count, seconds)
  values (p_company, p_today, now(), n, round(extract(epoch from clock_timestamp() - t0)::numeric, 1))
  on conflict (company) do update
     set computed_for = excluded.computed_for, computed_at = excluded.computed_at,
         row_count = excluded.row_count, seconds = excluded.seconds;
  return n;
end
$function$;
revoke all on function public.refresh_monthly_margin(text, date) from public, anon, authenticated;

-- Same permissions, same shape; only the source of the numbers changes.
create or replace function public.get_monthly_margin(p_company text, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set statement_timeout to '60s'
as $function$
declare acc dashboard_user_access; res jsonb; fresh boolean;
begin
  acc := rnd_gate(p_company, p_as);
  if acc.user_id is null or not gm_can_see_cost(acc, p_as) then return null; end if;
  select exists (select 1 from monthly_margin_runs r where r.company = p_company and r.computed_for = current_date) into fresh;
  if fresh then
    select jsonb_build_object('months', coalesce(jsonb_agg(jsonb_build_object('year', t.year, 'month', t.month, 'net', t.net,
             'cost', t.cost, 'covered', t.covered) order by t.year, t.month), '[]'::jsonb))
      into res
    from monthly_margin_store t
    where t.company = p_company and t.year <> all(coalesce(acc.hidden_years, '{}'::int[]));
  else
    select jsonb_build_object('months', coalesce(jsonb_agg(jsonb_build_object('year', t.year, 'month', t.month, 'net', t.net,
             'cost', t.cost, 'covered', t.covered) order by t.year, t.month), '[]'::jsonb))
      into res
    from monthly_margin_calc(p_company) t
    where t.year <> all(coalesce(acc.hidden_years, '{}'::int[]));
  end if;
  return res;
end;
$function$;
revoke all on function public.get_monthly_margin(text, uuid) from public, anon;
grant execute on function public.get_monthly_margin(text, uuid) to authenticated;

-- nightly job (re-scheduling with the same name replaces it)
select cron.schedule('refresh-monthly-margin', '30 2 * * *',
  $$select public.refresh_monthly_margin('pupik'); select public.refresh_monthly_margin('mt'); select public.refresh_monthly_margin('grow'); select public.refresh_monthly_margin('gold');$$);

-- fill it now so the pages are fast from today
select public.refresh_monthly_margin('pupik');
select public.refresh_monthly_margin('mt');
select public.refresh_monthly_margin('grow');
select public.refresh_monthly_margin('gold');
