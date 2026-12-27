-- Buying from suppliers, for the AI assistant: what is still to come (supplier_pipeline) and what was received
-- (stock_moves: imports and local purchases, kept apart). Both check the caller's company and page rights the same way the
-- R&D pages do (rnd_gate, which also refuses users limited to agents). Prices and values are returned only to users who
-- may see item costs, and to super admin.

create or replace function public.ai_supplier_orders(
  p_company text, p_supplier text default null, p_item text default null, p_limit integer default 30)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '15s'
as $function$
declare acc dashboard_user_access; res jsonb; v_money boolean; v_sup text; v_item text;
  v_today date := (now() at time zone 'Asia/Jerusalem')::date;
begin
  if (ai_gate()).user_id is null then return null; end if;
  acc := rnd_gate(p_company, null, 'rnd_import_cover');
  if acc.user_id is null then acc := rnd_gate(p_company, null, 'rnd_order_reco'); end if;
  if acc.user_id is null then return null; end if;
  v_money := coalesce(acc.show_item_cost, false) or is_super_admin();
  if not exists (select 1 from supplier_pipeline where company = p_company and qty > 0) then
    return jsonb_build_object('company', p_company, 'noData', true,
      'note', 'No open supplier orders are loaded for this company. Say the figure is not available, not that nothing is on order.');
  end if;
  -- the filters are plain text: % and _ typed by a user are not wildcards
  v_sup := '%' || replace(replace(replace(btrim(coalesce(p_supplier, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_item := '%' || replace(replace(replace(btrim(coalesce(p_item, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';

  with lines as (
    select case p.kind when 'B2' then 'ordered' else 'shipped' end as kind,
           coalesce(sp.supplier_name, upper(split_part(p.sku, '-', 1))) as supplier,
           p.doc_num, p.sku, p.item_name, p.qty, p.due_date, p.fob_price, p.currency,
           (p.kind = 'B2' and p.due_date < v_today) as overdue
      from supplier_pipeline p
      left join supplier_prefix sp on sp.prefix = upper(split_part(p.sku, '-', 1))
     where p.company = p_company and p.qty > 0
       and (nullif(btrim(p_supplier), '') is null or sp.supplier_name ilike v_sup or split_part(p.sku, '-', 1) ilike btrim(p_supplier))
       and (nullif(btrim(p_item), '') is null or p.sku ilike v_item or p.item_name ilike v_item)
  )
  select jsonb_build_object(
    'company', p_company,
    'loaded', (select to_char(max(loaded_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI') from supplier_pipeline where company = p_company),
    'today', to_char(v_today, 'YYYY-MM-DD'),
    'lineCount', (select count(*) from lines),
    'totals', (select coalesce(jsonb_object_agg(kind, j), '{}'::jsonb) from (
        select kind, jsonb_build_object('lines', count(*), 'qty', sum(qty),
                 'overdueLines', count(*) filter (where overdue), 'overdueQty', coalesce(sum(qty) filter (where overdue), 0),
                 'noDateLines', count(*) filter (where due_date is null)) as j
          from lines group by kind) t),
    'bySupplier', (select coalesce(jsonb_agg(j order by q desc), '[]'::jsonb) from (
        select sum(qty) as q, jsonb_build_object('supplier', supplier,
                 'orderedQty', coalesce(sum(qty) filter (where kind = 'ordered'), 0),
                 'overdueQty', coalesce(sum(qty) filter (where overdue), 0),
                 'shippedQty', coalesce(sum(qty) filter (where kind = 'shipped'), 0),
                 'nextAskedDelivery', to_char(min(due_date) filter (where kind = 'ordered' and due_date >= v_today), 'YYYY-MM-DD')) as j
          from lines group by supplier order by sum(qty) desc limit 40) s),
    'values', case when v_money then (select coalesce(jsonb_agg(jsonb_build_object(
                 'kind', kind, 'currency', currency, 'value', v, 'linesWithoutPrice', np) order by kind, currency), '[]'::jsonb) from (
        select kind, coalesce(currency, '?') as currency, sum(qty * fob_price) as v, count(*) filter (where fob_price is null) as np
          from lines group by kind, coalesce(currency, '?')) x) end,
    'valuesNote', case when v_money then 'An entry in values with no value means none of its lines has a price. Say how many lines lack a price; do not call other totals incomplete.' end,
    'lines', (select coalesce(jsonb_agg(jsonb_build_object(
                 'kind', kind, 'supplier', supplier, 'doc', doc_num, 'sku', sku, 'name', item_name, 'qty', qty,
                 case kind when 'ordered' then 'askedDelivery' else 'invoiceDate' end, to_char(due_date, 'YYYY-MM-DD'),
                 'overdue', case when overdue then true end,
                 'price', case when v_money then fob_price end, 'currency', case when v_money then currency end)
                 order by kind desc, due_date nulls last, doc_num, sku), '[]'::jsonb)
          from (select * from lines order by kind desc, due_date nulls last, doc_num, sku
                 limit greatest(1, least(coalesce(p_limit, 30), 100))) l)
  ) into res;
  if (res->>'lineCount')::int = 0 then
    res := res || jsonb_build_object('noMatch', true,
      'note', 'No open supplier order matches this filter. Check the supplier or item name before saying nothing is on order.');
  end if;
  return jsonb_strip_nulls(res);
end;
$function$;
revoke all on function public.ai_supplier_orders(text, text, text, integer) from public, anon;
grant execute on function public.ai_supplier_orders(text, text, text, integer) to authenticated;

create or replace function public.ai_purchases(
  p_company text, p_from date default null, p_to date default null,
  p_supplier text default null, p_item text default null, p_limit integer default 20)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '30s'
as $function$
declare acc dashboard_user_access; res jsonb; v_money boolean; v_sup text; v_item text; v_n integer;
  v_from date; v_to date; v_pfrom date; v_pto date; v_first date; v_last date; v_prev boolean;
begin
  if (ai_gate()).user_id is null then return null; end if;
  acc := rnd_gate(p_company);                                   -- Monthly / Yearly data pages
  if acc.user_id is null then acc := rnd_gate(p_company, null, 'rnd_import_cover'); end if;
  if acc.user_id is null then acc := rnd_gate(p_company, null, 'rnd_order_reco'); end if;
  if acc.user_id is null then return null; end if;
  v_money := coalesce(acc.show_item_cost, false) or is_super_admin();
  v_n := greatest(1, least(coalesce(p_limit, 20), 50));
  v_to := coalesce(p_to, (now() at time zone 'Asia/Jerusalem')::date);
  v_from := coalesce(p_from, date_trunc('year', v_to)::date);
  v_pfrom := (v_from - interval '1 year')::date;
  v_pto := (v_to - interval '1 year')::date;
  -- the same hidden-years rule as the Yearly data page: a period that touches a hidden year returns nothing
  if exists (select 1 from unnest(coalesce(acc.hidden_years, '{}'::int[])) h
              where h between extract(year from v_from)::int and extract(year from v_to)::int) then return null; end if;
  select min(move_date), max(move_date) into v_first, v_last
    from stock_moves
   where company = p_company and move_kind in ('import', 'local_purchase');
  if v_first is null or v_from > v_to or v_from > v_last or v_to < v_first then
    return jsonb_strip_nulls(jsonb_build_object('company', p_company, 'noData', true,
      'period', jsonb_build_object('from', v_from, 'to', v_to), 'dataFrom', v_first, 'dataTo', v_last,
      'note', 'There is no purchase data for this period. Say it is not available, not that nothing was bought.'));
  end if;
  v_prev := v_pfrom >= v_first and not exists (select 1 from unnest(coalesce(acc.hidden_years, '{}'::int[])) h
              where h between extract(year from v_pfrom)::int and extract(year from v_pto)::int);
  v_sup := '%' || replace(replace(replace(btrim(coalesce(p_supplier, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_item := '%' || replace(replace(replace(btrim(coalesce(p_item, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';

  with m as (
    select (s.move_date >= v_from) as cur, s.move_date, s.move_kind, s.item_sku as sku, s.qty, coalesce(s.cash, 0) as cash, s.doc_num,
           coalesce(sp.supplier_name, upper(split_part(s.item_sku, '-', 1))) as supplier
      from stock_moves s
      left join supplier_prefix sp on sp.prefix = upper(split_part(s.item_sku, '-', 1))
     where s.company = p_company and s.move_kind in ('import', 'local_purchase')
       and (s.move_date between v_from and v_to or (v_prev and s.move_date between v_pfrom and v_pto))
       and (nullif(btrim(p_supplier), '') is null or sp.supplier_name ilike v_sup or split_part(s.item_sku, '-', 1) ilike btrim(p_supplier))
       and (nullif(btrim(p_item), '') is null or s.item_sku ilike v_item
            or exists (select 1 from inventory i where i.company = s.company and i.sku = s.item_sku and i.name ilike v_item))
  )
  select jsonb_build_object(
    'company', p_company,
    'period', jsonb_build_object('from', v_from, 'to', v_to),
    'previousPeriod', case when v_prev then jsonb_build_object('from', v_pfrom, 'to', v_pto) end,
    'previousNote', case when not v_prev then 'No data for the same dates a year earlier: do not compare.' end,
    'lastMovement', v_last,
    'currency', case when v_money then 'ILS' end,
    'imports', (select jsonb_build_object('qty', coalesce(sum(qty), 0), 'value', case when v_money then coalesce(sum(cash), 0) end,
                  'docs', count(distinct doc_num)) from m where cur and move_kind = 'import'),
    'localPurchases', (select jsonb_build_object('qty', coalesce(sum(qty), 0), 'value', case when v_money then coalesce(sum(cash), 0) end,
                  'docs', count(distinct doc_num)) from m where cur and move_kind = 'local_purchase'),
    'previousImports', case when v_prev then (select jsonb_build_object('qty', coalesce(sum(qty), 0),
                  'value', case when v_money then coalesce(sum(cash), 0) end, 'docs', count(distinct doc_num)) from m where not cur and move_kind = 'import') end,
    'previousLocalPurchases', case when v_prev then (select jsonb_build_object('qty', coalesce(sum(qty), 0),
                  'value', case when v_money then coalesce(sum(cash), 0) end, 'docs', count(distinct doc_num)) from m where not cur and move_kind = 'local_purchase') end,
    'bySupplier', (select coalesce(jsonb_agg(j order by o desc), '[]'::jsonb) from (
        select coalesce(sum(cash) filter (where cur), 0) as o, jsonb_build_object('supplier', supplier,
                 'importQty', coalesce(sum(qty) filter (where cur and move_kind = 'import'), 0),
                 'localQty', coalesce(sum(qty) filter (where cur and move_kind = 'local_purchase'), 0),
                 'previousImportQty', case when v_prev then coalesce(sum(qty) filter (where not cur and move_kind = 'import'), 0) end,
                 'previousLocalQty', case when v_prev then coalesce(sum(qty) filter (where not cur and move_kind = 'local_purchase'), 0) end,
                 'importValue', case when v_money then coalesce(sum(cash) filter (where cur and move_kind = 'import'), 0) end,
                 'localValue', case when v_money then coalesce(sum(cash) filter (where cur and move_kind = 'local_purchase'), 0) end,
                 'previousImportValue', case when v_money and v_prev then coalesce(sum(cash) filter (where not cur and move_kind = 'import'), 0) end,
                 'previousLocalValue', case when v_money and v_prev then coalesce(sum(cash) filter (where not cur and move_kind = 'local_purchase'), 0) end) as j
          from m group by supplier order by coalesce(sum(cash) filter (where cur), 0) desc, supplier limit v_n) s),
    'byMonth', (select coalesce(jsonb_agg(jsonb_build_object('month', mth, 'importQty', iq, 'localQty', lq,
                  'importValue', case when v_money then iv end, 'localValue', case when v_money then lv end) order by mth), '[]'::jsonb) from (
        select to_char(move_date, 'YYYY-MM') as mth,
               coalesce(sum(qty) filter (where move_kind = 'import'), 0) as iq, coalesce(sum(qty) filter (where move_kind = 'local_purchase'), 0) as lq,
               coalesce(sum(cash) filter (where move_kind = 'import'), 0) as iv, coalesce(sum(cash) filter (where move_kind = 'local_purchase'), 0) as lv
          from m where cur group by 1) x),
    'topItems', (select coalesce(jsonb_agg(jsonb_build_object('sku', t.sku,
                  'name', (select i.name from inventory i where i.company = p_company and i.sku = t.sku limit 1),
                  'importQty', t.iq, 'localQty', t.lq, 'value', case when v_money then t.v end) order by t.v desc), '[]'::jsonb) from (
        select sku, coalesce(sum(qty) filter (where move_kind = 'import'), 0) as iq,
               coalesce(sum(qty) filter (where move_kind = 'local_purchase'), 0) as lq, sum(cash) as v
          from m where cur group by sku order by sum(cash) desc, sku limit v_n) t)
  ) into res;
  return jsonb_strip_nulls(res);
end;
$function$;
revoke all on function public.ai_purchases(text, date, date, text, text, integer) from public, anon;
grant execute on function public.ai_purchases(text, date, date, text, text, integer) to authenticated;
