-- AI assistant: slow-selling stock list (2026-12-10).
-- Items in stock that sell slowly: cover = stock / (12-month sales rate per day * 30.4) in months; items with stock but no
-- sales rate get cover null ("no sales"). Built on the Order recommendation engine, so it needs the same page right
-- (rnd_order_reco, which also excludes users limited to agents) on top of the assistant right.
create or replace function public.ai_slow_stock(
  p_company text, p_min_stock numeric default 20, p_min_cover_months numeric default 12,
  p_supplier text default null, p_sort text default 'cover', p_limit integer default 25)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '60s'
as $function$
declare acc dashboard_user_access; n int;
begin
  acc := ai_gate();
  if acc.user_id is null or p_company is null or not (p_company = any(acc.companies)) then return null; end if;
  acc := rnd_gate(p_company, null, 'rnd_order_reco');
  if acc.user_id is null then return null; end if;
  n := least(greatest(coalesce(p_limit, 25), 1), 50);
  return (
    with base as (
      select e.sku, e.item_name, e.supplier, e.stock, e.rate12, e.sold_qty12, e.sold_months12, e.sales_3m, e.last_sold,
             e.last_in_date, e.last_in_qty, e.trend,
             case when e.rate12 > 0 then round(e.stock / (e.rate12 * 30.4), 1) end as cover_months
        from order_engine(p_company, current_date, true) e
       where e.stock >= greatest(coalesce(p_min_stock, 0), 1) and not e.hidden
         and (p_supplier is null or e.supplier ilike '%' || p_supplier || '%')
    ), hit as (
      select * from base where cover_months is null or cover_months >= coalesce(p_min_cover_months, 12)
    ), top as (
      select * from hit
       order by case when p_sort = 'stock' then null else cover_months end desc nulls first, stock desc
       limit n
    )
    select jsonb_build_object(
      'asOf', current_date,
      'note', 'cover_months = stock / (rate_per_day * 30.4); null cover = stock but no sales in the last 12 months. No cost data: ranked by cover or stock quantity.',
      'matching', (select count(*) from hit),
      'shown', (select count(*) from top),
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'sku', t.sku, 'name', t.item_name, 'supplier', t.supplier, 'stock', t.stock, 'rate_per_day', round(t.rate12, 3),
          'cover_months', t.cover_months, 'sold_qty12', t.sold_qty12, 'sold_months12', t.sold_months12, 'sales_3m', t.sales_3m,
          'last_sold', t.last_sold, 'last_in_date', t.last_in_date, 'last_in_qty', t.last_in_qty, 'trend', round(t.trend, 2))
          order by case when p_sort = 'stock' then null else t.cover_months end desc nulls first, t.stock desc) from top t), '[]'::jsonb)
    )
  );
end;
$function$;
revoke all on function public.ai_slow_stock(text, numeric, numeric, text, text, integer) from public, anon;
grant execute on function public.ai_slow_stock(text, numeric, numeric, text, text, integer) to authenticated;
