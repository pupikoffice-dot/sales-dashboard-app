-- Client card "This month": free stock beside each item (20261231210000 + stock, stockMt).
-- inventory holds the free quantity of the 000 exports; a missing row means none.
create or replace function public.get_client_month(p_company text, p_client_id text, p_as uuid default null, p_today date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set statement_timeout to '30s'
as $function$
declare
  acc dashboard_user_access; lim boolean; owner text; members text[]; cos text[];
  d date; m0 date; y0 date; first_day date; months int; res jsonb; from_mt boolean;
begin
  acc := purchase_cards_gate(p_company, p_as, 'rnd_client_card');
  if acc.user_id is null or p_client_id is null then return null; end if;
  lim := acc.agents is not null and array_length(acc.agents, 1) is not null;
  if p_client_id like 'chain:%' then
    select coalesce(array_agg(cc.client_id), '{}') into members
    from client_chains cc
    where cc.company = p_company and cc.chain_id = substr(p_client_id, 7)
      and (not lim or cc.client_id in (select o.client_id from client_owner_v(p_company) o where o.agent_id = any(acc.agents)));
    if coalesce(array_length(members, 1), 0) = 0 then return null; end if;
  else
    owner := client_owner_of(p_company, p_client_id);
    if lim and (owner is null or not (owner = any(acc.agents))) then return null; end if;
    members := array[p_client_id];
  end if;

  -- Pupik also ships from the Monkeytime warehouse: a second figure, only for users who may see Monkeytime
  from_mt := p_company = 'pupik' and 'mt' = any(acc.companies);
  cos := array[p_company] || case when p_company = 'pupik' and 'grow' = any(acc.companies) then array['grow'] else '{}'::text[] end;
  d := coalesce(p_today, (now() at time zone 'Asia/Jerusalem')::date);
  m0 := date_trunc('month', d)::date;                  -- this month
  y0 := (m0 - interval '12 months')::date;             -- the same month last year, and the start of the 12 full months

  select min(s.line_date) into first_day from sales_lines s
   where s.company = any(cos) and s.client_id = any(members) and s.line_source like 'rep891%'
     and s.line_date >= y0 and s.line_date < m0 and s.year <> all(coalesce(acc.hidden_years, '{}'::int[]));
  months := greatest(1, least(12, coalesce((extract(year from m0)::int * 12 + extract(month from m0)::int)
                                         - (extract(year from first_day)::int * 12 + extract(month from first_day)::int), 1)));

  with l as (
    select coalesce(s.item_sku, '') as sku, s.item_name, s.line_date, coalesce(s.qty, 0) as qty, coalesce(s.cash, 0) as cash,
           case when s.line_source like 'rep891%' then 'sale' when s.line_source = '721-open-order' then 'ordered' else 'sent' end as kind
    from sales_lines s
    where s.client_id = any(members)
      and s.year <> all(coalesce(acc.hidden_years, '{}'::int[]))
      and (
        (s.company = any(cos) and s.line_source like 'rep891%' and s.line_date >= y0 and s.line_date <= d)
        or (s.company = p_company and s.line_source = '721-open-order')
        or (s.company = p_company and s.line_source = '720-open-delivery' and s.line_date >= d - 60)
      )
  ),
  items as (
    select sku, max(item_name) as line_name,
      coalesce(sum(cash) filter (where kind = 'sale' and line_date >= m0), 0) as cur,
      coalesce(sum(qty) filter (where kind = 'sale' and line_date >= m0), 0) as cur_qty,
      coalesce(sum(cash) filter (where kind = 'sale' and line_date >= y0 and line_date <= y0 + (d - m0)
                                   and line_date < y0 + interval '1 month'), 0) as ly,
      coalesce(sum(cash) filter (where kind = 'sale' and line_date < m0 and extract(day from line_date) <= extract(day from d)), 0) / months as usual_by_now,
      coalesce(sum(cash) filter (where kind = 'sale' and line_date < m0), 0) / months as usual_month,
      count(distinct line_date) filter (where kind = 'sale' and line_date < m0 and qty > 0) as prev_dates,
      min(line_date) filter (where kind = 'sale' and line_date < m0 and qty > 0) as first_prev,
      max(line_date) filter (where kind = 'sale' and line_date < m0 and qty > 0) as last_prev,
      coalesce(sum(qty) filter (where kind = 'ordered'), 0) as ordered_qty,
      coalesce(sum(cash) filter (where kind = 'ordered'), 0) as ordered_cash,
      coalesce(sum(qty) filter (where kind = 'sent'), 0) as sent_qty,
      coalesce(sum(cash) filter (where kind = 'sent'), 0) as sent_cash
    from l group by sku
  ),
  -- free stock only: warehouse 002 lives in held_stock, which is never read here
  stock as (
    select company, sku, sum(qty_on_hand) as qty from inventory
    where company in (p_company, case when from_mt then 'mt' else p_company end) and sku in (select sku from items)
    group by 1, 2
  )
  select jsonb_build_object(
    'today', d,
    'dataThrough', (select max(s.line_date) from sales_lines s where s.company = p_company and s.line_source like 'rep891%' and s.line_date <= d),
    'months', months,
    'items', coalesce(jsonb_agg(jsonb_build_object(
        'sku', i.sku,
        'name', coalesce(nullif(p.name, ''), i.line_name, i.sku),
        'brand', case when o.other then 'Other' else coalesce(sp.supplier_name, nullif(upper(split_part(i.sku, '-', 1)), ''), '(no brand)') end,
        'other', o.other,
        'cur', i.cur, 'curQty', i.cur_qty, 'ly', i.ly, 'usualByNow', round(i.usual_by_now, 2), 'usualMonth', round(i.usual_month, 2),
        'prevDates', i.prev_dates, 'firstPrev', i.first_prev, 'lastPrev', i.last_prev,
        'orderedQty', i.ordered_qty, 'orderedCash', i.ordered_cash, 'sentQty', i.sent_qty, 'sentCash', i.sent_cash,
        'stock', coalesce(own.qty, 0),
        'stockMt', case when from_mt then coalesce(mt.qty, 0) end
      )), '[]'::jsonb)
  ) into res
  from items i
  cross join lateral (select i.sku = '' or left(i.sku, 1) = '*' or upper(split_part(i.sku, '-', 1)) ~ '^[0-9]+$' as other) o
  left join item_pricing p on p.company = p_company and p.sku = i.sku
  left join supplier_prefix sp on sp.prefix = upper(split_part(i.sku, '-', 1))
  left join stock own on own.company = p_company and own.sku = i.sku
  left join stock mt on from_mt and mt.company = 'mt' and mt.sku = i.sku;
  return res;
end;
$function$;
revoke all on function public.get_client_month(text, text, uuid, date) from public, anon;
grant execute on function public.get_client_month(text, text, uuid, date) to authenticated;
