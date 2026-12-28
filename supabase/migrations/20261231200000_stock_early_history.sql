-- Stock history before the first full reading: Pupik's sales of Monkeytime's goods.
--
-- Pupik books goods it sells from Monkeytime's warehouse as bought from Monkeytime and then sold, often on different
-- days. Calculating backward from the first reading therefore showed them as Pupik stock that never existed (about
-- 1,100 Funko pieces where the first reading has 6). For an item Monkeytime has had in stock and Pupik did not stock at
-- its first full reading, both entries are now left out of Pupik, and Pupik's sales and credits count for Monkeytime.
-- Items Pupik stocks, and everything from the first full reading on, are unchanged.
-- After applying: select rebuild_stock_daily('pupik', current_date - 400); select rebuild_stock_daily('mt', current_date - 400);
-- then select refresh_item_sellable_rate('pupik'); select refresh_item_sellable_rate('mt');

create or replace function public.stock_early_net_change(p_company text, p_from date, p_to date)
returns table (sku text, day date, net numeric)
language sql
stable
set search_path to 'public'
as $function$
  with pupik_first as (
    select min(f.day) as day from (select i.day from inventory_daily i where i.company = 'pupik'
                                    group by i.day having count(*) >= 800) f
  ),
  -- fixed by Pupik's first reading and Monkeytime readings up to the day of this repair: later stock does not
  -- rewrite old days
  mt_only as (
    select distinct m.sku as item from inventory_daily m, pupik_first f
     where f.day is not null and m.company = 'mt' and m.close_qty > 0 and m.day <= date '2026-12-28'
       and not exists (select 1 from inventory_daily p
                        where p.company = 'pupik' and p.day = f.day and p.sku = m.sku and p.open_qty > 0)
  )
  select u.sku, u.day, sum(u.net) as net
  from (
    select n.sku, n.day, n.net from stock_net_change(p_company, p_from, p_to) n
     where not (p_company = 'pupik' and n.sku in (select item from mt_only))
    union all
    select s.item_sku, s.line_date, -(case when coalesce(s.cash, 0) < 0 then -abs(s.qty) else s.qty end)
    from sales_lines s
    where p_company = 'mt' and s.company = 'pupik' and s.line_date between p_from and p_to
      and s.qty is not null and s.line_source like 'rep891%'
      and s.item_sku in (select item from mt_only)
  ) u
  group by u.sku, u.day;
$function$;
revoke all on function public.stock_early_net_change(text, date, date) from public, anon, authenticated;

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
    select sku, day, net from stock_early_net_change(p_company, p_from, d0 - 1)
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
