-- Repair of the daily stock history.
--
-- Two faults spoiled it:
--   * at times the Pupik stock file held Monkeytime's stock, so those readings were recorded under pupik;
--   * from 29/10 to 26/12/2026 the recorder only saw newly added rows, so most days hold a handful of items.
--
-- This migration keeps real readings in inventory_daily (moving misfiled ones to mt) and marks the incomplete days in
-- stock_gap_days. rebuild_stock_daily then calculates those days, flagged estimated, from the last full reading plus
-- purchases minus ORDERS plus credits (stock leaves the free quantity when it is ordered, not when it is invoiced).
-- Pupik ships some items from Monkeytime's warehouse, so its orders for them reduce Monkeytime's stock. Each estimate is
-- kept between the full readings before and after the day. Readings recorded on an incomplete day are kept as they are.
-- History before the first full reading is still calculated from invoices (stock_net_change): the new rule was only
-- tested on the period with readings.
-- The container that arrived on 20/12 was in free stock on 20-21/12 and moved to the held warehouse afterwards: the
-- items held there are left empty on those two days.
-- After applying: select repair_misfiled_stock_readings(); select mark_stock_gap_days(); select mark_held_stock_days();
--                 select rebuild_stock_daily('pupik', current_date - 400); select rebuild_stock_daily('mt', current_date - 400);

create table if not exists public.stock_gap_days (
  company text not null,
  day     date not null,
  primary key (company, day)
);
alter table public.stock_gap_days enable row level security;   -- no policies: internal
revoke all on public.stock_gap_days from anon, authenticated;

create table if not exists public.stock_hidden_days (
  company text not null,
  sku     text not null,
  day     date not null,
  primary key (company, sku, day)
);
alter table public.stock_hidden_days enable row level security;   -- no policies: internal
revoke all on public.stock_hidden_days from anon, authenticated;

-- Takes the held list once. It is not refreshed: items released later must not reappear, nor new ones disappear.
create or replace function public.mark_held_stock_days()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n integer;
begin
  if exists (select 1 from stock_hidden_days) then return 0; end if;
  insert into stock_hidden_days (company, sku, day)
  select h.company, h.sku, d.day
    from held_stock h cross join (values (date '2026-12-20'), (date '2026-12-21')) d(day)
   where h.company = 'mt' and h.qty_unalloc + h.qty_alloc > 0;
  get diagnostics n = row_count;
  return n;
end;
$function$;
revoke all on function public.mark_held_stock_days() from public, anon, authenticated;

-- A wrong load is a large batch recorded under pupik that is mostly Funko (a Monkeytime-only brand).
-- Safe to run again: once repaired, no such batch is left.
create or replace function public.repair_misfiled_stock_readings()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $function$
declare
  n_moved integer; n_kept integer; n_removed integer; n_close integer;
begin
  drop table if exists t_bad_load;
  create temp table t_bad_load on commit drop as
    -- a wrong file stays for hours: later loads of it only update rows, so look at closing times too
    select day, at_minute
      from (select day, sku, date_trunc('minute', open_at) as at_minute from inventory_daily
             where company = 'pupik' and day between date '2026-10-13' and date '2026-12-27'
            union
            select day, sku, date_trunc('minute', close_at) from inventory_daily
             where company = 'pupik' and day between date '2026-10-13' and date '2026-12-27') t
     group by 1, 2
    having count(*) >= 500 and count(*) filter (where sku like 'FNK%') > count(*) * 0.3;

  -- the reading in a wrong load is Monkeytime's
  insert into inventory_daily (day, company, sku, name, open_qty, open_at, close_qty, close_at)
  select i.day, 'mt', i.sku, i.name, i.open_qty, i.open_at, i.open_qty, i.open_at
    from inventory_daily i
    join t_bad_load b on b.day = i.day and b.at_minute = date_trunc('minute', i.open_at)
   where i.company = 'pupik' and btrim(i.sku) <> 'סך הכל'
  on conflict (day, company, sku) do nothing;
  get diagnostics n_moved = row_count;

  -- an item in both files: a later right load gave pupik its own figure
  update inventory_daily i set open_qty = i.close_qty, open_at = i.close_at
    from t_bad_load b
   where i.company = 'pupik' and b.day = i.day and b.at_minute = date_trunc('minute', i.open_at)
     and not exists (select 1 from t_bad_load c where c.day = i.day and c.at_minute = date_trunc('minute', i.close_at));
  get diagnostics n_kept = row_count;

  -- recorded by wrong loads only
  delete from inventory_daily i using t_bad_load b
   where i.company = 'pupik' and b.day = i.day and b.at_minute = date_trunc('minute', i.open_at);
  get diagnostics n_removed = row_count;

  -- the day ended on a wrong load: keep the earlier pupik figure
  update inventory_daily i set close_qty = i.open_qty, close_at = i.open_at
    from t_bad_load b
   where i.company = 'pupik' and b.day = i.day and b.at_minute = date_trunc('minute', i.close_at);
  get diagnostics n_close = row_count;

  return jsonb_build_object('moved_to_mt', n_moved, 'kept_pupik_figure', n_kept,
                            'removed_from_pupik', n_removed, 'closing_restored', n_close);
end;
$function$;
revoke all on function public.repair_misfiled_stock_readings() from public, anon, authenticated;

-- A day is incomplete when it holds far fewer items than the company's stock file (pupik ~1,100, mt ~700).
-- Only the period up to the recorder fix is looked at.
create or replace function public.mark_stock_gap_days()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n integer;
begin
  delete from stock_gap_days;
  insert into stock_gap_days (company, day)
  select f.company, g.day::date
    from (select company, min(day) as first_day from inventory_daily where company in ('pupik', 'mt') group by 1) f
    cross join lateral generate_series(f.first_day, date '2026-12-26', interval '1 day') g(day)
   where (select count(*) from inventory_daily i where i.company = f.company and i.day = g.day::date)
         < case f.company when 'pupik' then 800 else 450 end;
  get diagnostics n = row_count;
  return n;
end;
$function$;
revoke all on function public.mark_stock_gap_days() from public, anon, authenticated;

-- Net change of the free quantity per item over [p_from, p_to], for the days between two real readings.
create or replace function public.stock_gap_net_change(p_company text, p_from date, p_to date)
returns table (sku text, day date, net numeric)
language sql
stable
set search_path to 'public'
as $function$
  with pupik_full as (
    select day from inventory_daily where company = 'pupik' group by day having count(*) >= 800
  ),
  -- Pupik's full readings around the period: fixed in time, so a later sell-out does not rewrite old days
  around as (
    select (select max(day) from pupik_full where day < p_from) as day
    union
    select (select min(day) from pupik_full where day >= p_to)
  ),
  -- held by Monkeytime and not stocked by Pupik then: Pupik's orders for these are shipped by Monkeytime
  mt_only as (
    select distinct i.sku as item from inventory_daily i
     where i.company = 'mt'
       and not exists (select 1 from inventory_daily p join around a on a.day = p.day
                        where p.company = 'pupik' and p.sku = i.sku and p.close_qty > 0)
  )
  select u.sku, u.day, sum(u.qty) as net
  from (
    select m.item_sku as sku, m.move_date as day, m.qty
    from stock_moves m
    where m.company = p_company and m.move_date between p_from and p_to
    union all
    select s.item_sku, s.line_date, case when s.line_source = '722-order' then -s.qty else abs(s.qty) end
    from sales_lines s
    where s.company = p_company and s.line_date between p_from and p_to
      and s.item_sku is not null and s.qty is not null
      and (s.line_source = '722-order' or (s.line_source like 'rep891%' and coalesce(s.cash, 0) < 0))
      and not (p_company = 'pupik' and s.line_source = '722-order' and s.item_sku in (select item from mt_only))
    union all
    select s.item_sku, s.line_date, -s.qty
    from sales_lines s
    where p_company = 'mt' and s.company = 'pupik' and s.line_source = '722-order'
      and s.line_date between p_from and p_to and s.qty is not null
      and s.item_sku in (select item from mt_only)
  ) u
  group by u.sku, u.day;
$function$;
revoke all on function public.stock_gap_net_change(text, date, date) from public, anon, authenticated;

create or replace function public.rebuild_stock_daily(p_company text, p_from date default date '2026-01-01')
returns integer
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '300s'
as $function$
declare
  d0 date;
  n integer;
  n_total integer := 0;
begin
  -- the first full reading: earlier history is calculated backward from it
  select min(i.day) into d0 from inventory_daily i
   where i.company = p_company
     and not exists (select 1 from stock_gap_days g where g.company = p_company and g.day = i.day);
  if d0 is null then return 0; end if;

  delete from stock_daily where company = p_company;

  -- real readings (on incomplete days: the items that were recorded)
  insert into stock_daily (company, sku, day, close_qty, estimated)
  select company, sku, day, close_qty, false
  from inventory_daily
  where company = p_company and day >= d0 and close_qty is not null
    and not (company = 'mt' and day between date '2026-12-22' and date '2026-12-26')
    and not exists (select 1 from stock_hidden_days h
                     where h.company = inventory_daily.company and h.sku = inventory_daily.sku and h.day = inventory_daily.day);
  get diagnostics n = row_count; n_total := n_total + n;

  -- rebuilt days before the first full reading
  with anchor as (
    select sku, open_qty as qty from inventory_daily where company = p_company and day = d0
  ),
  net as (
    select sku, day, net from stock_net_change(p_company, p_from, d0 - 1)
  ),
  skus as (
    select sku from anchor
    union
    select sku from net
  ),
  grid as (
    select k.sku, g.day::date as day
    from skus k cross join generate_series(p_from, d0 - 1, interval '1 day') g(day)
  ),
  calc as (
    select g.sku, g.day,
           coalesce(a.qty, 0)
             - coalesce(sum(coalesce(n.net, 0)) over (
                 partition by g.sku order by g.day
                 rows between 1 following and unbounded following), 0) as raw_qty
    from grid g
    left join anchor a on a.sku = g.sku
    left join net n on n.sku = g.sku and n.day = g.day
  )
  insert into stock_daily (company, sku, day, close_qty, estimated, clamped)
  select p_company, sku, day, greatest(raw_qty, 0), true, raw_qty < 0
  from calc
  where raw_qty <> 0 or sku in (select sku from anchor);
  get diagnostics n = row_count; n_total := n_total + n;

  -- incomplete days after it: last full reading before the day, plus what came in, minus what was ordered,
  -- never outside the range of the full readings around the day (an item missing from a reading counts as 0).
  -- Monkeytime 22-26/12/2026 is left empty: the container goods moved to the held warehouse could show there.
  with full_days as (
    select distinct i.day from inventory_daily i
     where i.company = p_company
       and not exists (select 1 from stock_gap_days x where x.company = p_company and x.day = i.day)
  ),
  gap as (
    select g.day,
           (select max(f.day) from full_days f where f.day < g.day) as prev_day,
           (select min(f.day) from full_days f where f.day > g.day) as next_day
    from stock_gap_days g
    where g.company = p_company and g.day > d0
      and not (p_company = 'mt' and g.day between date '2026-12-22' and date '2026-12-26')
  ),
  prev as (
    select g.day, i.sku, i.close_qty as qty
    from gap g join inventory_daily i on i.company = p_company and i.day = g.prev_day
  ),
  net as (
    select g.day, x.sku, sum(x.net) as net
    from gap g cross join lateral stock_gap_net_change(p_company, g.prev_day + 1, g.day) x
    group by g.day, x.sku
  ),
  calc as (
    select coalesce(p.day, m.day) as day, coalesce(p.sku, m.sku) as sku,
           coalesce(p.qty, 0) as prev_qty,
           coalesce(p.qty, 0) + coalesce(m.net, 0) as raw_qty, p.sku is not null as was_listed
    from prev p full join net m on m.day = p.day and m.sku = p.sku
  ),
  bounded as (
    select c.day, c.sku, c.raw_qty, c.was_listed,
           case when g.next_day is null then greatest(c.raw_qty, 0)
                else least(greatest(c.raw_qty, least(c.prev_qty, coalesce(nx.close_qty, 0))),
                           greatest(c.prev_qty, coalesce(nx.close_qty, 0))) end as qty
    from calc c
    join gap g on g.day = c.day
    left join inventory_daily nx on nx.company = p_company and nx.day = g.next_day and nx.sku = c.sku
  )
  insert into stock_daily (company, sku, day, close_qty, estimated, clamped)
  select p_company, sku, day, greatest(qty, 0), true, raw_qty < 0
  from bounded
  where (qty <> 0 or was_listed)
    and not exists (select 1 from stock_hidden_days h
                     where h.company = p_company and h.sku = bounded.sku and h.day = bounded.day)
  on conflict (company, sku, day) do nothing;
  get diagnostics n = row_count; n_total := n_total + n;

  return n_total;
end;
$function$;
revoke all on function public.rebuild_stock_daily(text, date) from public, anon, authenticated;

-- Selling rate (order recommendations): a day with no stock history for the company, or an item left out on purpose
-- above, is unknown, not "out of stock". Patched in place like 20261204100000 (fails loudly if the text changed).
do $mig$
declare
  d text;
  r_old constant text := $t$case when par.sd0 is null or g.day - 1 < par.sd0 then null else coalesce(d.close_qty, 0) end as open_qty,$t$;
  r_new constant text := $t$case when par.sd0 is null or g.day - 1 < par.sd0
                  or not exists (select 1 from stock_daily x where x.company = p_company and x.day = g.day - 1)
                  or exists (select 1 from stock_hidden_days h where h.company = p_company and h.sku = g.sku and h.day = g.day - 1)
                then null else coalesce(d.close_qty, 0) end as open_qty,$t$;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p
   where p.proname = 'item_sellable_rate' and p.pronamespace = 'public'::regnamespace
     and pg_get_function_identity_arguments(p.oid) = 'p_company text, p_today date';
  if d is null then raise exception 'item_sellable_rate not found'; end if;
  if position('stock_hidden_days' in d) > 0 then return; end if;   -- already patched
  if position(r_old in d) = 0 then raise exception 'item_sellable_rate text is not as expected; not patched'; end if;
  execute replace(d, r_old, r_new);
end
$mig$;

-- The raw readings function is not used by the app and would show what the history leaves out.
revoke execute on function public.get_stock_daily(text, date, date) from public, anon, authenticated;
