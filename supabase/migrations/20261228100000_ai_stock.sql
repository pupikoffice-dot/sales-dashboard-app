-- Stock history and stock load time, for the AI assistant. Quantities only, no cost. Current stock by brand needs
-- nothing new: the assistant calls the Stock by brand page's own functions.
-- ai_stock_history checks what the Stock history page checks (company, page right) plus the assistant right and the
-- user's hidden years. It adds the figures up here, because the page's own function returns every item for every day.

create or replace function public.ai_stock_asof()
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare acc dashboard_user_access;
begin
  acc := ai_gate();
  if acc.user_id is null then return null; end if;
  -- from the stock rows themselves: the daily recorder's own times miss loads that only update rows
  return (select coalesce(jsonb_object_agg(company, at), '{}'::jsonb) from (
    select company, to_char(max(synced_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI') as at
      from inventory where company = any(acc.companies) group by company) x);
end;
$function$;
revoke all on function public.ai_stock_asof() from public, anon;
grant execute on function public.ai_stock_asof() to authenticated;

create or replace function public.ai_stock_history(
  p_company text, p_from date default null, p_to date default null, p_sku text default null, p_brand text default null)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '30s'
as $function$
declare acc dashboard_user_access; res jsonb;
  -- Since the sync's v032 (29 October 2026) stock rows are updated in place, and the daily recorder only sees new rows:
  -- later days hold a handful of items. Stop before them until the recorder is fixed and those days are repaired.
  v_good constant date := date '2026-10-28'; v_recorded date;
  v_first date; v_last date; v_from date; v_to date; v_start date; v_end date; v_step text;
  v_sku text := nullif(btrim(p_sku), ''); v_brand text := nullif(btrim(p_brand), ''); v_like text; v_skus text[];
begin
  acc := ai_gate();
  if acc.user_id is null or p_company is null or not (p_company = any(acc.companies)) then return null; end if;
  if not (is_super_admin() or 'stock_history' = any(coalesce(acc.modules, '{}'::text[]))) then return null; end if;

  -- Pupik's first recorded day (14 October 2026), from which all its earlier days are calculated, holds Monkeytime's
  -- stock too, and some later days do as well. Refused until that history is repaired.
  if p_company = 'pupik' then
    return jsonb_build_object('company', p_company, 'noData', true,
      'note', 'Pupik stock history is not reliable at the moment (some recorded days mix in Monkeytime stock), so no past figures are given. Say this, never that the stock was zero. Current stock: stock_by_brand or item_card.');
  end if;

  select min(day), max(day) into v_first, v_last from stock_daily where company = p_company;
  v_recorded := v_last;
  v_last := least(v_last, v_good);
  v_to := least(coalesce(p_to, v_last), v_last);
  v_from := least(coalesce(p_from, v_to - 90), v_to);
  if v_first is null or v_to < v_first then
    return jsonb_strip_nulls(jsonb_build_object('company', p_company, 'noData', true, 'historyFrom', v_first, 'historyTo', v_last,
      'note', 'There is no stock history for this company and date. Say it is not available, never that the stock was zero.'));
  end if;
  v_from := greatest(v_from, v_first);
  -- the same hidden-years rule as the other look-ups: a period that touches a hidden year returns nothing
  if exists (select 1 from unnest(coalesce(acc.hidden_years, '{}'::int[])) h
              where h between extract(year from v_from)::int and extract(year from v_to)::int) then return null; end if;

  -- not every day has a record: use the nearest earlier one
  select max(day) into v_start from stock_daily where company = p_company and day <= v_from;
  select max(day) into v_end from stock_daily where company = p_company and day <= v_to;
  v_step := case when v_end - v_start <= 31 then 'day' when v_end - v_start <= 180 then 'week' else 'month' end;

  if v_sku is not null then
    select array_agg(sku) into v_skus from (
      select distinct sku from stock_daily where company = p_company and upper(sku) = upper(v_sku)) x;
  elsif v_brand is not null then
    -- plain text: % and _ typed by a user are not wildcards
    v_like := '%' || replace(replace(replace(v_brand, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    select array_agg(k.sku) into v_skus
      from (select distinct sku from stock_daily where company = p_company) k
      left join supplier_prefix sp on sp.prefix = upper(split_part(k.sku, '-', 1))
     where (case
              when left(k.sku, 1) = '*' or upper(split_part(k.sku, '-', 1)) ~ '^[0-9]+$'
                then case p_company when 'pupik' then 'Pupik' when 'mt' then 'Monkeytime' when 'gold' then 'Gold' else initcap(p_company) end
              else coalesce(sp.supplier_name, nullif(upper(split_part(k.sku, '-', 1)), ''), '(no brand)')
            end) ilike v_like;
  end if;
  if (v_sku is not null or v_brand is not null) and v_skus is null then
    return jsonb_build_object('company', p_company, 'noMatch', true,
      'note', 'No item of this sku or brand appears in this company''s stock history. Say nothing matched, never that the stock was zero; it may be held under another company.');
  end if;

  with days as (
    select day, bool_or(estimated) as estimated from stock_daily
     where company = p_company and day between v_start and v_end group by day
  ),
  sample as (
    select day, estimated from days
     where day in (select max(day) from days group by date_trunc(v_step, day)) or day in (v_start, v_end)
  ),
  totals as (
    select s.day, s.estimated, coalesce(sum(d.close_qty), 0) as qty, count(d.sku) filter (where d.close_qty > 0) as items
      from sample s
      left join stock_daily d on d.company = p_company and d.day = s.day and (v_skus is null or d.sku = any(v_skus))
     group by s.day, s.estimated
  ),
  -- what changed most between the first and last day: per brand for a whole company, per item for a brand
  moved as (
    select case when v_brand is null then
             case when left(d.sku, 1) = '*' or upper(split_part(d.sku, '-', 1)) ~ '^[0-9]+$'
                    then case p_company when 'pupik' then 'Pupik' when 'mt' then 'Monkeytime' when 'gold' then 'Gold' else initcap(p_company) end
                  else coalesce(sp.supplier_name, nullif(upper(split_part(d.sku, '-', 1)), ''), '(no brand)') end
           else d.sku end as key,
           coalesce(sum(d.close_qty) filter (where d.day = v_start), 0) as a,
           coalesce(sum(d.close_qty) filter (where d.day = v_end), 0) as b
      from stock_daily d
      left join supplier_prefix sp on sp.prefix = upper(split_part(d.sku, '-', 1))
     where v_sku is null and v_start < v_end and d.company = p_company and d.day in (v_start, v_end)
       and (v_skus is null or d.sku = any(v_skus))
     group by 1
  ),
  -- one item: runs of recorded days with nothing in stock
  numbered as (select day, row_number() over (order by day) as n from days),
  empty as (
    select x.day, x.n - row_number() over (order by x.n) as grp from numbered x
     where v_sku is not null and not exists (
       select 1 from stock_daily d where d.company = p_company and d.day = x.day and d.sku = any(v_skus) and d.close_qty > 0)
  ),
  spells as (select min(day) as f, max(day) as t, count(*) as c from empty group by grp)
  select jsonb_build_object(
    'company', p_company, 'sku', v_sku, 'brand', v_brand, 'unit', 'pieces',
    'name', case when v_sku is not null then (select name from item_pricing p where p.company = p_company and p.sku = v_skus[1] limit 1) end,
    'historyFrom', v_first, 'historyTo', v_last,
    'asked', jsonb_build_object('from', p_from, 'to', p_to),
    'incompleteAfter', case when v_recorded > v_good and coalesce(p_to, v_recorded) > v_good then
        'Daily stock records after ' || to_char(v_good, 'YYYY-MM-DD') || ' are incomplete, so history stops there. Say this. Current stock: stock_by_brand or item_card.' end,
    'start', (select jsonb_build_object('date', day, 'qty', qty, 'itemsInStock', items, 'estimated', estimated) from totals where day = v_start),
    'end', (select jsonb_build_object('date', day, 'qty', qty, 'itemsInStock', items, 'estimated', estimated) from totals where day = v_end),
    'step', v_step,
    'points', (select jsonb_agg(jsonb_build_object('date', day, 'qty', qty, 'estimated', case when estimated then true end) order by day) from totals),
    'biggestChanges', case when v_sku is null and v_start < v_end then (select coalesce(jsonb_agg(jsonb_build_object(
          case when v_brand is null then 'brand' else 'sku' end, key, 'startQty', a, 'endQty', b, 'change', b - a) order by abs(b - a) desc), '[]'::jsonb)
        from (select * from moved where a <> b order by abs(b - a) desc, key limit 10) m) end,
    'recordedDays', (select count(*) from days),
    'outOfStockDays', case when v_sku is not null then (select count(*) from empty) end,
    'outOfStock', case when v_sku is not null then (select coalesce(jsonb_agg(jsonb_build_object('from', f, 'to', t, 'recordedDays', c) order by f), '[]'::jsonb)
        from (select * from spells order by f desc limit 20) s) end,
    'note', 'estimated = calculated from stock movements, not counted: say it is approximate. Dates are recorded days; some calendar days have no record.'
  ) into res;
  return jsonb_strip_nulls(res);
end;
$function$;
revoke all on function public.ai_stock_history(text, date, date, text, text) from public, anon;
grant execute on function public.ai_stock_history(text, date, date, text, text) to authenticated;
