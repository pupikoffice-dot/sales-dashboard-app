-- R&D > Cards > Brand card (page permission rnd_brand_card), and local purchases in the item's past costs.
-- A brand is the supplier name of the SKU prefix, named as on Stock by brand: '*' and numeric prefixes count as the company itself.
-- Same gate, hidden years and agent scoping as the item card. Costs (margin, stock value, order prices) only for users who may see them.

create or replace function public.brand_name(p_company text, p_sku text, p_supplier_name text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case
    when left(coalesce(p_sku, ''), 1) = '*' or upper(split_part(coalesce(p_sku, ''), '-', 1)) ~ '^[0-9]+$'
      then case p_company when 'pupik' then 'Pupik' when 'mt' then 'Monkeytime' when 'grow' then 'Grow' when 'gold' then 'Gold'
           else initcap(p_company) end
    else coalesce(p_supplier_name, nullif(upper(split_part(p_sku, '-', 1)), ''), '(no brand)')
  end;
$$;
revoke all on function public.brand_name(text, text, text) from public, anon, authenticated;

-- Every item of one company with its brand: items ever sold, in stock, or on an open supplier order.
create or replace function public.brand_items(p_company text)
returns table(sku text, brand text)
language sql
stable
security definer
set search_path to 'public'
as $$
  select s.sku, brand_name(p_company, s.sku, sp.supplier_name)
  from (
    select item_sku as sku from purchase_facts where company = p_company
    union
    select sku from inventory where company = p_company
    union
    select sku from supplier_pipeline where company = p_company
  ) s
  left join supplier_prefix sp on sp.prefix = upper(split_part(s.sku, '-', 1))
  where btrim(coalesce(s.sku, '')) not in ('', 'סך הכל');   -- the stock file's grand-total line is not an item
$$;
revoke all on function public.brand_items(text) from public, anon, authenticated;

create or replace function public.get_brand_list(p_company text, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set statement_timeout to '30s'
as $function$
declare acc dashboard_user_access; cur int; lim boolean; mine text[]; res jsonb;
begin
  acc := purchase_cards_gate(p_company, p_as, 'rnd_brand_card');
  if acc.user_id is null then return null; end if;
  lim := acc.agents is not null and array_length(acc.agents, 1) is not null;
  if lim then
    select coalesce(array_agg(o.client_id), '{}') into mine from client_owner_v(p_company) o where o.agent_id = any(acc.agents);
  end if;
  cur := extract(year from (now() at time zone 'Asia/Jerusalem'))::int * 12 + extract(month from (now() at time zone 'Asia/Jerusalem'))::int;

  with i as materialized (select * from brand_items(p_company)),
  sales as (
    select f.item_sku, sum(f.cash_sold - f.cash_returned) as cash
    from purchase_facts f
    where f.company = p_company and f.year * 12 + f.month > cur - 12
      and f.year <> all(coalesce(acc.hidden_years, '{}'::int[]))
      and (not lim or f.client_id = any(mine))
    group by f.item_sku
  ),
  stock as (select sku, sum(qty_on_hand) as qty from inventory where company = p_company group by sku)
  select coalesce(jsonb_agg(to_jsonb(b) order by b.cash12 desc nulls last, b.brand), '[]'::jsonb) into res
  from (
    select i.brand, count(*) as items, sum(s.cash) as cash12, coalesce(sum(k.qty), 0) as stock
    from i
    left join sales s on s.item_sku = i.sku
    left join stock k on k.sku = i.sku
    group by i.brand
  ) b;
  return res;
end;
$function$;
revoke all on function public.get_brand_list(text, uuid) from public, anon;
grant execute on function public.get_brand_list(text, uuid) to authenticated;

create or replace function public.get_brand_card(p_company text, p_brand text, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set statement_timeout to '30s'
as $function$
declare
  acc dashboard_user_access; y int; m int; cur int; through int; lim boolean; can_cost boolean; mine text[];
  skus text[]; res jsonb;
begin
  acc := purchase_cards_gate(p_company, p_as, 'rnd_brand_card');
  if acc.user_id is null or p_brand is null then return null; end if;
  can_cost := gm_can_see_cost(acc, p_as);
  lim := acc.agents is not null and array_length(acc.agents, 1) is not null;
  if lim then
    select coalesce(array_agg(o.client_id), '{}') into mine from client_owner_v(p_company) o where o.agent_id = any(acc.agents);
  end if;
  y := extract(year from (now() at time zone 'Asia/Jerusalem'))::int;
  m := extract(month from (now() at time zone 'Asia/Jerusalem'))::int;
  cur := y * 12 + m;
  through := m - 1;   -- year against year: January up to the last full month
  select array_agg(b.sku) into skus from brand_items(p_company) b where b.brand = p_brand;
  if skus is null then return null; end if;

  with u as materialized (
    select g.item_sku, g.year, g.unit_cost from gm_unit_cost(p_company) g where can_cost and g.item_sku = any(skus)
  ),
  f as materialized (
    select f.item_sku, f.client_id, f.year::int as year, f.month::int as month, f.year * 12 + f.month as ym,
           f.qty_sold, f.qty_returned, f.cash_sold - f.cash_returned as net, f.qty_sold - f.qty_returned as nq,
           f.first_date, f.last_date, u.unit_cost
    from purchase_facts f
    left join u on u.item_sku = f.item_sku and u.year = f.year
    where f.company = p_company and f.item_sku = any(skus)
      and f.year <> all(coalesce(acc.hidden_years, '{}'::int[]))
      and (not lim or f.client_id = any(mine))
  ),
  stock as (select sku, sum(qty_on_hand) as qty from inventory where company = p_company and sku = any(skus) group by sku),
  cost as (select sku, max(cost) as cost from item_pricing_admin where can_cost and company = p_company and sku = any(skus) group by sku),
  months as (
    select year, month, sum(qty_sold) as sold, sum(qty_returned) as returned, sum(net) as cash,
           sum(nq * unit_cost) as cost, sum(net) filter (where unit_cost is not null) as covered
    from f where ym > cur - 24 group by year, month
  ),
  top_items as (
    select item_sku, sum(nq) as qty, sum(net) as cash,
           sum(nq * unit_cost) as cost, sum(net) filter (where unit_cost is not null) as covered
    from f where ym > cur - 12 group by item_sku order by sum(net) desc nulls last, item_sku limit 20
  ),
  top_clients as (
    select client_id, sum(nq) as qty, sum(net) as cash, count(distinct ym) as months_bought, max(last_date) as last_date,
           sum(nq * unit_cost) as cost, sum(net) filter (where unit_cost is not null) as covered
    from f where ym > cur - 12 group by client_id order by sum(net) desc nulls last, client_id limit 15
  ),
  -- bought the brand in 3 or more months of the year before the last 3, and nothing since
  stopped as (
    select client_id, sum(nq) filter (where ym <= cur - 3) as qty, sum(net) filter (where ym <= cur - 3) as cash,
           count(distinct ym) filter (where ym between cur - 14 and cur - 3) as months_bought, max(last_date) as last_date,
           sum(nq * unit_cost) filter (where ym <= cur - 3) as cost,
           sum(net) filter (where ym <= cur - 3 and unit_cost is not null) as covered
    from f
    group by client_id
    having count(distinct ym) filter (where ym between cur - 14 and cur - 3) >= 3
       and coalesce(max(ym) filter (where qty_sold > 0), 0) <= cur - 3
    order by sum(net) filter (where ym <= cur - 3) desc nulls last, client_id
    limit 15
  ),
  names as (select erp_client_id, max(nullif(name, '')) as name from clients where company = p_company group by erp_client_id),
  orders as (
    select p.kind, p.doc_num, p.sku, p.item_name, p.qty, p.due_date, p.fob_price, p.currency
    from supplier_pipeline p
    where not lim and p.company = p_company and p.qty > 0 and p.sku = any(skus)
  )
  select jsonb_build_object(
    'scoped', lim,
    'showCost', can_cost,
    'brand', p_brand,
    'items', cardinality(skus),
    'itemsInStock', (select count(*) from stock where qty > 0),
    'stock', (select coalesce(sum(qty), 0) from stock),
    'stockValue', case when can_cost then (select sum(s.qty * c.cost) from stock s join cost c on c.sku = s.sku where c.cost is not null) end,
    'stockNoCost', case when can_cost then (select count(*) from stock s left join cost c on c.sku = s.sku where s.qty > 0 and c.cost is null) end,
    'sold12', (select coalesce(sum(qty_sold), 0) from f where ym > cur - 12),
    'returned12', (select coalesce(sum(qty_returned), 0) from f where ym > cur - 12),
    'sold3', (select coalesce(sum(nq), 0) from f where ym > cur - 3),
    'cash12', (select coalesce(sum(net), 0) from f where ym > cur - 12),
    'cost12', (select sum(nq * unit_cost) from f where ym > cur - 12),
    'covered12', (select sum(net) filter (where unit_cost is not null) from f where ym > cur - 12),
    'clients12', (select count(distinct client_id) from f where ym > cur - 12 and qty_sold > 0),
    'last', (select max(last_date) from f),
    'vs', case when through > 0 and (y - 1) <> all(coalesce(acc.hidden_years, '{}'::int[])) then jsonb_build_object(
        'year', y, 'throughMonth', through,
        'cy', (select jsonb_build_object('qty', coalesce(sum(nq), 0), 'cash', coalesce(sum(net), 0),
                 'clients', count(distinct client_id) filter (where qty_sold > 0)) from f where year = y and month <= through),
        'ly', (select jsonb_build_object('qty', coalesce(sum(nq), 0), 'cash', coalesce(sum(net), 0),
                 'clients', count(distinct client_id) filter (where qty_sold > 0)) from f where year = y - 1 and month <= through)) end,
    'months', (select coalesce(jsonb_agg(jsonb_build_object('y', year, 'm', month, 'sold', sold, 'returned', returned, 'cash', cash,
                  'cost', cost, 'covered', covered) order by year, month), '[]'::jsonb) from months),
    'topItems', (select coalesce(jsonb_agg(jsonb_build_object('sku', t.item_sku,
                    'name', coalesce((select nullif(p.name, '') from item_pricing p where p.company = p_company and p.sku = t.item_sku limit 1), t.item_sku),
                    'qty', t.qty, 'cash', t.cash, 'stock', coalesce(s.qty, 0), 'cost', t.cost, 'covered', t.covered)
                  order by t.cash desc nulls last, t.item_sku), '[]'::jsonb)
                 from top_items t left join stock s on s.sku = t.item_sku),
    'topClients', (select coalesce(jsonb_agg(jsonb_build_object('id', c.client_id, 'name', coalesce(n.name, c.client_id),
                    'qty', c.qty, 'cash', c.cash, 'months', c.months_bought, 'last', c.last_date, 'cost', c.cost, 'covered', c.covered)
                  order by c.cash desc nulls last, c.client_id), '[]'::jsonb)
                   from top_clients c left join names n on n.erp_client_id = c.client_id),
    'stopped', (select coalesce(jsonb_agg(jsonb_build_object('id', c.client_id, 'name', coalesce(n.name, c.client_id),
                    'qty', c.qty, 'cash', c.cash, 'months', c.months_bought, 'last', c.last_date, 'cost', c.cost, 'covered', c.covered)
                  order by c.cash desc nulls last, c.client_id), '[]'::jsonb)
                from stopped c left join names n on n.erp_client_id = c.client_id),
    -- B2 = ordered (date = asked delivery); B6 = invoiced and on the way (date = invoice or sailing, not arrival)
    'orderTotals', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'lines', lines, 'qty', qty) order by kind), '[]'::jsonb)
                    from (select kind, count(*) as lines, sum(qty) as qty from orders group by kind) t),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'doc', doc_num, 'sku', sku, 'name', item_name, 'qty', qty,
                   'date', due_date, 'price', case when can_cost then fob_price end, 'currency', case when can_cost then currency end)
                 order by kind, due_date nulls last, doc_num, sku), '[]'::jsonb)
               from (select * from orders order by kind, due_date nulls last, doc_num, sku limit 100) o)
  ) into res;
  return res;
end;
$function$;
revoke all on function public.get_brand_card(text, text, uuid) from public, anon;
grant execute on function public.get_brand_card(text, text, uuid) to authenticated;

-- Item past costs: imports as before ('history', also used by the cost hover and the assistant), plus 'local' = local purchases.
create or replace function public.get_item_cost_history(p_company text, p_sku text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set statement_timeout to '30s'
as $function$
declare acc dashboard_user_access; res jsonb;
begin
  acc := get_dashboard_access(auth.uid());
  if acc.user_id is null or not (acc.show_item_cost or is_super_admin()) then return null; end if;
  if p_company is null or not (p_company = any(acc.companies)) then return null; end if;
  with h as (
    select m.move_kind, m.move_date, m.doc_num, sum(m.qty) as qty, sum(m.cash) / sum(m.qty) as uc,
           row_number() over (partition by m.move_kind order by m.move_date desc, m.doc_num desc) as n
    from stock_moves m
    where m.company = p_company and m.item_sku = p_sku and m.move_kind in ('import', 'local_purchase') and m.qty > 0 and m.cash > 0
    group by m.move_kind, m.move_date, m.doc_num
  ),
  kinds as (
    select move_kind, jsonb_agg(jsonb_build_object('date', to_char(move_date, 'YYYY-MM-DD'), 'cost', round(uc, 4), 'qty', qty, 'doc', doc_num)
                                order by n) as rows
    from h where n <= 30 group by move_kind
  )
  select jsonb_build_object(
    'cost', (select a.cost from item_pricing_admin a where a.company = p_company and a.sku = p_sku and a.cost > 0 limit 1),
    'history', coalesce((select rows from kinds where move_kind = 'import'), '[]'::jsonb),
    'local', coalesce((select rows from kinds where move_kind = 'local_purchase'), '[]'::jsonb))
  into res;
  return res;
end;
$function$;
