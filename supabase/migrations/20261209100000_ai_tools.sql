-- AI assistant, stage 2: the data the assistant may read (owner plan 2026-12-04).
--
-- The rule: the assistant never reads tables. Its edge function calls the database with the caller's own sign-in token,
-- and every look-up is a function that checks that caller's access first. Most look-ups reuse the dashboard's own
-- functions unchanged (client / item search and cards, last-year comparison, yearly figures, order recommendation),
-- so the assistant sees exactly what the same user sees on those pages. This migration adds only what has no page
-- function yet:
--   ai_gate()            who may use the assistant at all (super admin, or the 'ai_assistant' page once it is granted)
--   ai_my_access()       what the caller may see, in plain terms, for the assistant's instructions
--   ai_sales_summary()   sales totals for a date range, grouped by month / brand / client / item / agent / category
--
-- ai_sales_summary uses the same rows and the same restrictions as the dashboard's sales download
-- (get_dashboard_sales_range_v2): invoice lines only (rep891), the caller's companies, hidden years, and for a user
-- limited to agents only those agents' lines. Net = the sum of cash, as on the Sales pages.

create or replace function public.ai_gate()
 returns dashboard_user_access
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare acc dashboard_user_access;
begin
  acc := get_dashboard_access(auth.uid());
  if acc.user_id is null then return null; end if;
  if not (is_super_admin() or 'ai_assistant' = any(coalesce(acc.modules, '{}'::text[]))) then return null; end if;
  return acc;
end;
$function$;
revoke all on function public.ai_gate() from public, anon, authenticated;
grant execute on function public.ai_gate() to service_role;

create or replace function public.ai_my_access()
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
  return jsonb_build_object(
    'companies', to_jsonb(coalesce(acc.companies, '{}'::text[])),
    'limitedToAgents', case when acc.agents is not null and array_length(acc.agents, 1) is not null then to_jsonb(acc.agents) else null end,
    'hiddenYears', to_jsonb(coalesce(acc.hidden_years, '{}'::int[])),
    'pages', to_jsonb(coalesce(acc.modules, '{}'::text[])),
    'superAdmin', is_super_admin()
  );
end;
$function$;
revoke all on function public.ai_my_access() from public, anon;
grant execute on function public.ai_my_access() to authenticated;

create or replace function public.ai_sales_summary(
  p_company text, p_from date, p_to date, p_group text default 'month', p_limit integer default 25)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '30s'
 set work_mem to '64MB'
as $function$
declare acc dashboard_user_access; lim boolean; n int; res jsonb;
begin
  acc := ai_gate();
  if acc.user_id is null or p_company is null or not (p_company = any(acc.companies)) then return null; end if;
  if p_from is null or p_to is null or p_to < p_from then
    return jsonb_build_object('error', 'Give a valid date range (from <= to).');
  end if;
  if p_to - p_from > 3700 then
    return jsonb_build_object('error', 'Date range too long; use at most about 10 years.');
  end if;
  if coalesce(p_group, '') not in ('total', 'month', 'brand', 'client', 'item', 'agent', 'category') then
    return jsonb_build_object('error', 'group must be one of: total, month, brand, client, item, agent, category.');
  end if;
  n := least(greatest(coalesce(p_limit, 25), 1), 100);
  lim := acc.agents is not null and array_length(acc.agents, 1) is not null;

  with l as (
    select s.line_date, s.year, s.month, s.agent_erp_id as agent, s.client_id, s.client_name, s.doc_num,
           s.item_sku, s.item_name, s.qty, s.cash,
           coalesce(nullif(s.tablet_cat, ''), ic.tablet_cat) as category,
           case
             when left(coalesce(s.item_sku, ''), 1) = '*' or upper(split_part(coalesce(s.item_sku, ''), '-', 1)) ~ '^[0-9]+$'
               then '(company items)'
             else coalesce(nullif(s.supplier, ''), sp.supplier_name, nullif(upper(split_part(s.item_sku, '-', 1)), ''), '(no brand)')
           end as brand
      from sales_lines s
      left join item_catalog ic on ic.company = s.company and ic.sku = s.item_sku
      left join supplier_prefix sp on sp.prefix = upper(split_part(s.item_sku, '-', 1))
     where s.company = p_company
       and s.line_source ilike 'rep891%'
       and s.line_date between p_from and p_to
       and (s.year is null or s.year <> all(coalesce(acc.hidden_years, '{}'::int[])))
       and (not lim or s.agent_erp_id = any(acc.agents))
  ),
  g as (
    select case p_group
             when 'month' then to_char(line_date, 'YYYY-MM')
             when 'brand' then brand
             when 'client' then client_id
             when 'item' then item_sku
             when 'agent' then coalesce(agent, '(none)')
             when 'category' then coalesce(category, '(none)')
             else 'total' end as k,
           case p_group
             when 'client' then max(client_name)
             when 'item' then max(item_name)
             else null end as name,
           sum(cash) as net, sum(cash) filter (where cash > 0) as sold, -sum(cash) filter (where cash < 0) as credits,
           sum(qty) as qty, count(distinct doc_num) as docs, count(distinct client_id) as clients
      from l
     group by 1
  ),
  ranked as (
    select g.*, row_number() over (order by case when p_group = 'month' then null else net end desc nulls last, k) as rn
      from g
  )
  select jsonb_build_object(
    'company', p_company,
    'from', p_from, 'to', p_to, 'group', p_group,
    'limitedToAgents', case when lim then to_jsonb(acc.agents) else null end,
    'hiddenYears', to_jsonb(coalesce(acc.hidden_years, '{}'::int[])),
    'totals', (select jsonb_build_object(
                 'net', round(coalesce(sum(cash), 0)), 'sold', round(coalesce(sum(cash) filter (where cash > 0), 0)),
                 'credits', round(coalesce(-sum(cash) filter (where cash < 0), 0)), 'qty', round(coalesce(sum(qty), 0)),
                 'docs', count(distinct doc_num), 'clients', count(distinct client_id)) from l),
    'groups', (select count(*) from g),
    'rows', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 'key', k, 'name', name, 'net', round(coalesce(net, 0)), 'sold', round(coalesce(sold, 0)),
                 'credits', round(coalesce(credits, 0)), 'qty', round(coalesce(qty, 0)), 'docs', docs, 'clients', clients))
                 order by case when p_group = 'month' then k end, rn)
               from ranked where p_group = 'month' or rn <= n), '[]'::jsonb)
  ) into res;
  return res;
end;
$function$;
revoke all on function public.ai_sales_summary(text, date, date, text, integer) from public, anon;
grant execute on function public.ai_sales_summary(text, date, date, text, integer) to authenticated;
