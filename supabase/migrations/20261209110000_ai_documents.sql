-- AI assistant, stage 2 (addition): order / invoice look-ups and last prices (owner request 2026-12-09).
--   ai_item_lines()  recent lines of an item (optionally for one client), newest first, with the price per piece.
--                    Covers "last 3 orders of item X" and "last price this client paid for item X".
--   ai_documents()   find documents (orders, invoices, open orders, open delivery notes) by number, client and/or date
--                    range; headers always, full lines when only a few documents match.
-- Same access rules as ai_sales_summary: the AI page right, the caller's companies, hidden years, and for a user
-- limited to agents only lines of those agents (lines without an agent are then left out). Price per piece = line cash
-- divided by quantity (what was actually invoiced or ordered, after any discount); credit-note lines are marked.

create or replace function public.ai_line_kinds(p_kind text)
 returns text[]
 language sql
 immutable
as $$
  select case p_kind
    when 'orders' then array['722-order']
    when 'open_orders' then array['721-open-order']
    when 'delivery_notes' then array['720-open-delivery']
    else null end;   -- 'invoices' is matched with rep891% by the callers
$$;
revoke all on function public.ai_line_kinds(text) from public, anon;
grant execute on function public.ai_line_kinds(text) to authenticated;

create or replace function public.ai_item_lines(
  p_company text, p_sku text, p_client_id text default null, p_kind text default 'invoices', p_limit integer default 10)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '30s'
as $function$
declare acc dashboard_user_access; lim boolean; n int; srcs text[]; res jsonb;
begin
  acc := ai_gate();
  if acc.user_id is null or p_company is null or not (p_company = any(acc.companies)) then return null; end if;
  if coalesce(p_kind, '') not in ('invoices', 'orders', 'open_orders', 'delivery_notes') then
    return jsonb_build_object('error', 'kind must be one of: invoices, orders, open_orders, delivery_notes.');
  end if;
  if coalesce(btrim(p_sku), '') = '' then return jsonb_build_object('error', 'Give an item sku.'); end if;
  n := least(greatest(coalesce(p_limit, 10), 1), 50);
  lim := acc.agents is not null and array_length(acc.agents, 1) is not null;
  srcs := ai_line_kinds(p_kind);

  select jsonb_build_object(
    'company', p_company, 'kind', p_kind, 'sku', p_sku, 'clientId', p_client_id,
    'limitedToAgents', case when lim then to_jsonb(acc.agents) else null end,
    'hiddenYears', to_jsonb(coalesce(acc.hidden_years, '{}'::int[])),
    'lines', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'date', t.line_date, 'doc', t.doc_num, 'clientId', t.client_id, 'client', t.client_name, 'agent', t.agent_erp_id,
        'qty', t.qty, 'cash', round(t.cash, 2),
        'unitPrice', case when t.qty <> 0 then round(t.cash / t.qty, 2) end,
        'creditNote', case when t.cash < 0 or t.qty < 0 then true end))
      order by t.line_date desc, t.id desc), '[]'::jsonb))
  into res
  from (
    select s.* from sales_lines s
     where s.company = p_company and s.item_sku = p_sku
       and (p_client_id is null or s.client_id = p_client_id)
       and ((p_kind = 'invoices' and s.line_source ilike 'rep891%') or (p_kind <> 'invoices' and s.line_source = any(srcs)))
       and (s.year is null or s.year <> all(coalesce(acc.hidden_years, '{}'::int[])))
       and (not lim or s.agent_erp_id = any(acc.agents))
     order by s.line_date desc, s.id desc
     limit n
  ) t;
  return res;
end;
$function$;
revoke all on function public.ai_item_lines(text, text, text, text, integer) from public, anon;
grant execute on function public.ai_item_lines(text, text, text, text, integer) to authenticated;

create or replace function public.ai_documents(
  p_company text, p_kind text default 'orders', p_doc text default null, p_client_id text default null,
  p_from date default null, p_to date default null, p_limit integer default 15)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '30s'
as $function$
declare acc dashboard_user_access; lim boolean; n int; srcs text[]; doc text; res jsonb;
begin
  acc := ai_gate();
  if acc.user_id is null or p_company is null or not (p_company = any(acc.companies)) then return null; end if;
  if coalesce(p_kind, '') not in ('invoices', 'orders', 'open_orders', 'delivery_notes') then
    return jsonb_build_object('error', 'kind must be one of: invoices, orders, open_orders, delivery_notes.');
  end if;
  doc := nullif(btrim(coalesce(p_doc, '')), '');
  if doc is null and p_client_id is null and p_from is null and p_to is null then
    return jsonb_build_object('error', 'Give a document number, a client, or a date range.');
  end if;
  if doc is not null and length(doc) < 3 then
    return jsonb_build_object('error', 'Give at least 3 characters of the document number.');
  end if;
  if p_from is not null and p_to is not null and p_to < p_from then
    return jsonb_build_object('error', 'Date range is reversed (from > to).');
  end if;
  n := least(greatest(coalesce(p_limit, 15), 1), 50);
  lim := acc.agents is not null and array_length(acc.agents, 1) is not null;
  srcs := ai_line_kinds(p_kind);

  with l as (
    select s.* from sales_lines s
     where s.company = p_company
       and ((p_kind = 'invoices' and s.line_source ilike 'rep891%') or (p_kind <> 'invoices' and s.line_source = any(srcs)))
       and (doc is null or s.doc_num = doc or s.doc_num like '%' || replace(replace(doc, '%', ''), '_', '') )
       and (p_client_id is null or s.client_id = p_client_id)
       and (p_from is null or s.line_date >= p_from)
       and (p_to is null or s.line_date <= p_to)
       and (s.year is null or s.year <> all(coalesce(acc.hidden_years, '{}'::int[])))
       and (not lim or s.agent_erp_id = any(acc.agents))
  ),
  d as (
    select doc_num, min(line_date) as date, max(client_id) as client_id, max(client_name) as client, max(agent_erp_id) as agent,
           count(*) as lines, round(sum(cash), 2) as cash, round(sum(qty), 2) as qty
      from l group by doc_num
  ),
  top as (select * from d order by date desc, doc_num desc limit n)
  select jsonb_build_object(
    'company', p_company, 'kind', p_kind,
    'limitedToAgents', case when lim then to_jsonb(acc.agents) else null end,
    'hiddenYears', to_jsonb(coalesce(acc.hidden_years, '{}'::int[])),
    'matchingDocuments', (select count(*) from d),
    'documents', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'doc', doc_num, 'date', date, 'clientId', client_id, 'client', client, 'agent', agent,
        'lines', lines, 'cash', cash, 'qty', qty,
        'items', case when (select count(*) from top) <= 3 then
          (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
              'sku', x.item_sku, 'name', x.item_name, 'qty', x.qty, 'cash', round(x.cash, 2),
              'unitPrice', case when x.qty <> 0 then round(x.cash / x.qty, 2) end)) order by x.id)
             from (select * from l where l.doc_num = top.doc_num order by l.id limit 60) x) end))
        order by date desc, doc_num desc) from top), '[]'::jsonb)
  ) into res;
  return res;
end;
$function$;
revoke all on function public.ai_documents(text, text, text, text, date, date, integer) from public, anon;
grant execute on function public.ai_documents(text, text, text, text, date, date, integer) to authenticated;
