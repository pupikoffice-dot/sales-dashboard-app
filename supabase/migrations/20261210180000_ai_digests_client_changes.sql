-- Stage 4b of the AI brain, digest 4: unusual client changes (big drops and jumps, last 90 days vs the same days a year earlier).
-- Replaces ai_build_digests and ai_digests from 20261210170000. Same restrictions as lapsed_clients: companies, hidden years, agent limit
-- (client tagged with the agent of its latest line).

create or replace function public.ai_build_digests(p_company text default 'pupik')
returns jsonb
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '120s'
set work_mem to '64MB'
as $function$
declare as_of date; n_brand int; n_lapsed int; n_run int; n_chg int;
begin
  select max(line_date) into as_of from sales_lines where company = p_company and line_source ilike 'rep891%' and line_date <= current_date;
  if as_of is null then return jsonb_build_object('error', 'no sales lines for ' || p_company); end if;

  delete from ai_digests where company = p_company and kind in ('brand_vs_last_year', 'lapsed_clients', 'running_out', 'client_changes');

  with per(period, cf, ct, pf, pt) as (values
    ('mtd',        date_trunc('month', as_of::timestamp)::date,                                         as_of,
                   (date_trunc('month', as_of::timestamp) - interval '1 year')::date,                  (as_of - interval '1 year')::date),
    ('last_month', (date_trunc('month', as_of::timestamp) - interval '1 month')::date,                  (date_trunc('month', as_of::timestamp) - interval '1 day')::date,
                   (date_trunc('month', as_of::timestamp) - interval '13 months')::date,               (date_trunc('month', as_of::timestamp) - interval '1 year' - interval '1 day')::date),
    ('ytd',        date_trunc('year', as_of::timestamp)::date,                                          as_of,
                   (date_trunc('year', as_of::timestamp) - interval '1 year')::date,                   (as_of - interval '1 year')::date)
  ),
  l as (
    select s.line_date, coalesce(s.agent_erp_id, '(none)') as agent, s.cash,
           case
             when left(coalesce(s.item_sku, ''), 1) = '*' or upper(split_part(coalesce(s.item_sku, ''), '-', 1)) ~ '^[0-9]+$' then '(company items)'
             else coalesce(nullif(s.supplier, ''), sp.supplier_name, nullif(upper(split_part(s.item_sku, '-', 1)), ''), '(no brand)')
           end as brand
      from sales_lines s
      left join supplier_prefix sp on sp.prefix = upper(split_part(s.item_sku, '-', 1))
     where s.company = p_company and s.line_source ilike 'rep891%' and s.line_date >= as_of - 800 and s.line_date <= as_of
  ),
  j as (
    select per.period, per.cf, per.ct, per.pf, per.pt, l.brand, l.agent, l.cash, (l.line_date between per.cf and per.ct) as is_cur
      from per join l on l.line_date between per.cf and per.ct or l.line_date between per.pf and per.pt
  ),
  g as (
    select period, cf, ct, pf, pt, brand, agent, grouping(brand) as gb, grouping(agent) as ga,
           coalesce(sum(cash) filter (where is_cur), 0) as cur, coalesce(sum(cash) filter (where not is_cur), 0) as prev
      from j
     group by grouping sets ((period, cf, ct, pf, pt, brand, agent), (period, cf, ct, pf, pt, brand), (period, cf, ct, pf, pt, agent), (period, cf, ct, pf, pt))
  )
  insert into ai_digests (company, kind, period, scope, scope_key, scope_name, agent, years, as_of, facts, summary)
  select p_company, 'brand_vs_last_year', period,
         case when ga = 1 then 'company' else 'agent' end,
         case when gb = 1 then '(total)' else brand end,
         case when gb = 1 then 'All brands' else brand end,
         case when ga = 1 then null else agent end,
         array(select distinct extract(year from d)::int from unnest(array[cf, ct, pf, pt]) d),
         as_of,
         jsonb_build_object('net', round(cur), 'net_last_year', round(prev), 'change', round(cur - prev),
                            'change_pct', case when prev <> 0 then round((cur - prev) / abs(prev) * 100, 1) end,
                            'from', cf, 'to', ct, 'last_year_from', pf, 'last_year_to', pt),
         format('%s %s to %s, %s%s: net %s vs %s in %s to %s',
                period, cf, ct, case when gb = 1 then 'all brands' else brand end,
                case when ga = 1 then '' else ', agent ' || agent end,
                to_char(round(cur), 'FM999,999,999,990'), to_char(round(prev), 'FM999,999,999,990'), pf, pt)
    from g
   where cur <> 0 or prev <> 0;
  get diagnostics n_brand = row_count;

  insert into ai_digests (company, kind, period, scope, scope_key, scope_name, agent, years, as_of, facts, summary)
  select p_company, 'lapsed_clients', 'lapsed90', 'company', c.client_id, c.name, c.agent,
         array(select distinct extract(year from d)::int from unnest(array[as_of - 455, as_of]) d),
         as_of,
         jsonb_build_object('last_purchase', c.last_purchase, 'days_since', as_of - c.last_purchase, 'net_prior', round(c.net_prior),
                            'documents_prior', c.docs, 'agent', c.agent),
         format('%s (%s): last purchase %s, %s days ago; net %s in the year before the cutoff', c.name, c.client_id, c.last_purchase, as_of - c.last_purchase, to_char(round(c.net_prior), 'FM999,999,999,990'))
    from (
      select s.client_id, max(s.client_name) as name,
             (array_agg(coalesce(s.agent_erp_id, '(none)') order by s.line_date desc))[1] as agent,
             max(s.line_date) filter (where s.cash > 0) as last_purchase,
             sum(s.cash) filter (where s.line_date <= as_of - 90) as net_prior,
             count(distinct s.doc_num) filter (where s.line_date <= as_of - 90) as docs
        from sales_lines s
       where s.company = p_company and s.line_source ilike 'rep891%' and s.client_id is not null
         and s.line_date > as_of - 455 and s.line_date <= as_of
       group by s.client_id
    ) c
   where c.last_purchase is not null and c.last_purchase <= as_of - 90 and coalesce(c.net_prior, 0) >= 1000;
  get diagnostics n_lapsed = row_count;

  -- Items that are out or need ordering now (Order recommendation engine, visible items only).
  insert into ai_digests (company, kind, period, scope, scope_key, scope_name, agent, years, as_of, facts, summary)
  select p_company, 'running_out', 'now', 'company', e.sku, e.item_name, null, '{}', current_date,
         jsonb_build_object('status', e.status, 'supplier', e.supplier, 'stock', e.stock, 'rate_per_day', round(e.rate12, 3),
                            'months_left', e.months_left, 'run_out', e.run_out, 'order_by', e.order_by, 'order_qty', e.order_qty,
                            'on_order_qty', e.pipeline_qty, 'last_in_date', e.last_in_date, 'last_in_qty', e.last_in_qty,
                            'b2_due', e.b2_due, 'b6_arrival', e.b6_arrival),
         format('%s (%s), %s: status %s, stock %s, %s months left, suggested order %s', e.item_name, e.sku, coalesce(e.supplier, '-'),
                e.status, e.stock, coalesce(e.months_left::text, '-'), e.order_qty)
    from order_engine(p_company, current_date, true) e
   where not e.hidden and e.status in ('out', 'order', 'late') and e.order_qty > 0;
  get diagnostics n_run = row_count;

  -- Unusual client changes: last 90 days against the same 90 days a year earlier (same days, so no seasonality).
  -- drop = still buying but at half or less of last year (last year at least 3,000); jump = at least double (now at least 3,000).
  -- Clients with no purchase at all in the last 90 days are in lapsed_clients, not here.
  insert into ai_digests (company, kind, period, scope, scope_key, scope_name, agent, years, as_of, facts, summary)
  select p_company, 'client_changes', 'last90_vs_ly', 'company', c.client_id, c.name, c.agent,
         array(select distinct extract(year from d)::int from unnest(array[as_of - 89 - 365, as_of]) d),
         as_of,
         jsonb_build_object('direction', case when c.cur < c.prev then 'drop' else 'jump' end,
                            'net', round(c.cur), 'net_last_year', round(c.prev), 'change', round(c.cur - c.prev),
                            'change_pct', case when c.prev <> 0 then round((c.cur - c.prev) / abs(c.prev) * 100, 1) end,
                            'from', as_of - 89, 'to', as_of, 'last_year_from', as_of - 89 - 365, 'last_year_to', as_of - 365, 'agent', c.agent),
         format('%s (%s): %s, net %s in the last 90 days vs %s in the same days a year earlier', c.name, c.client_id,
                case when c.cur < c.prev then 'drop' else 'jump' end,
                to_char(round(c.cur), 'FM999,999,999,990'), to_char(round(c.prev), 'FM999,999,999,990'))
    from (
      select s.client_id, max(s.client_name) as name,
             (array_agg(coalesce(s.agent_erp_id, '(none)') order by s.line_date desc))[1] as agent,
             coalesce(sum(s.cash) filter (where s.line_date > as_of - 90), 0) as cur,
             coalesce(sum(s.cash) filter (where s.line_date <= as_of - 365 and s.line_date > as_of - 365 - 90), 0) as prev,
             count(*) filter (where s.line_date > as_of - 90 and s.cash > 0) as buys_now
        from sales_lines s
       where s.company = p_company and s.line_source ilike 'rep891%' and s.client_id is not null
         and s.line_date > as_of - 365 - 90 and s.line_date <= as_of
         and (s.line_date > as_of - 90 or s.line_date <= as_of - 365)
       group by s.client_id
    ) c
   where c.buys_now > 0
     and ((c.prev >= 3000 and c.cur <= c.prev * 0.5) or (c.cur >= 3000 and c.cur >= c.prev * 2));
  get diagnostics n_chg = row_count;

  return jsonb_build_object('asOf', as_of, 'brand_rows', n_brand, 'lapsed_rows', n_lapsed, 'running_out_rows', n_run, 'client_change_rows', n_chg);
end;
$function$;
revoke all on function public.ai_build_digests(text) from public, anon, authenticated;
grant execute on function public.ai_build_digests(text) to service_role;

-- Reader used by the chat (with the caller's own token).
create or replace function public.ai_digests(
  p_company text, p_kind text, p_period text default null, p_scope text default null,
  p_sort text default 'change', p_limit integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare acc dashboard_user_access; racc dashboard_user_access; lim boolean; n int; res jsonb;
begin
  acc := ai_gate();
  if acc.user_id is null or p_company is null or not (p_company = any(acc.companies)) then return null; end if;
  if coalesce(p_kind, '') not in ('brand_vs_last_year', 'lapsed_clients', 'running_out', 'client_changes') then
    return jsonb_build_object('error', 'kind must be brand_vs_last_year, lapsed_clients, running_out or client_changes.');
  end if;
  if p_kind = 'running_out' then
    racc := rnd_gate(p_company, null, 'rnd_order_reco');  -- same page right as the Order recommendation (also refuses agent-limited users)
    if racc.user_id is null then return null; end if;
  end if;
  n := least(greatest(coalesce(p_limit, 25), 1), 100);
  lim := acc.agents is not null and array_length(acc.agents, 1) is not null;

  with d as (
    select * from ai_digests x
     where x.company = p_company and x.kind = p_kind
       and (p_period is null or x.period = p_period)
       and (p_scope is null or x.scope_key ilike '%' || p_scope || '%' or coalesce(x.scope_name, '') ilike '%' || p_scope || '%' or coalesce(x.facts->>'supplier', '') ilike '%' || p_scope || '%')
       and not (x.years && coalesce(acc.hidden_years, '{}'::int[]))
       and case when lim then x.agent = any(acc.agents) and (x.scope = 'agent' or x.kind in ('lapsed_clients', 'client_changes'))
                else x.scope = 'company' end
  ),
  top as (
    select * from d
     order by case when p_kind = 'running_out' then coalesce((facts->>'rate_per_day')::numeric, 0) - 1000 * coalesce((facts->>'months_left')::numeric, 0)
                   when p_kind = 'lapsed_clients' then coalesce((facts->>'net_prior')::numeric, 0)
                   when p_sort = 'net' then coalesce((facts->>'net')::numeric, 0)
                   else abs(coalesce((facts->>'change')::numeric, 0)) end desc, id
     limit n
  )
  select jsonb_build_object(
           'asOf', (select max(as_of) from d),
           'computedAt', (select max(computed_at) from d),
           'note', case when p_kind = 'brand_vs_last_year'
                        then 'Net sales (invoiced minus credits, ILS) per brand against the same days a year earlier; "(total)" is all brands. Figures cover up to asOf and are rebuilt nightly.'
                        when p_kind = 'running_out' then 'Visible items that are out of stock or need ordering now (status out, order or late), most urgent first (fewest months left, then fastest selling). rate_per_day is pieces per day; months_left, run_out, order_by and suggested order_qty come from the Order recommendation. Rebuilt nightly.'
                        when p_kind = 'client_changes' then 'Clients still buying whose net sales in the last 90 days are at least double (jump, now at least 3,000) or at most half (drop, last year at least 3,000) of the same 90 days a year earlier; biggest change in ILS first. Clients with no purchase at all in 90 days are under lapsed_clients. Rebuilt nightly.'
                        else 'Clients who bought in the 12 months before a 90-day cutoff but have had no purchase in the last 90 days; net_prior is their net sales before the cutoff. Rebuilt nightly.' end
                    || case when lim then ' Showing only the agents this user is limited to; each row is for one agent.' else '' end,
           'matching', (select count(*) from d),
           'shown', (select count(*) from top),
           'items', coalesce((select jsonb_agg(jsonb_build_object('period', period, 'key', scope_key, 'name', scope_name, 'agent', agent, 'facts', facts, 'summary', summary) order by
                       case when p_kind = 'running_out' then coalesce((facts->>'rate_per_day')::numeric, 0) - 1000 * coalesce((facts->>'months_left')::numeric, 0)
                   when p_kind = 'lapsed_clients' then coalesce((facts->>'net_prior')::numeric, 0)
                            when p_sort = 'net' then coalesce((facts->>'net')::numeric, 0)
                            else abs(coalesce((facts->>'change')::numeric, 0)) end desc, id) from top), '[]'::jsonb))
    into res;
  return res;
end;
$function$;
revoke all on function public.ai_digests(text, text, text, text, text, integer) from public, anon;
grant execute on function public.ai_digests(text, text, text, text, text, integer) to authenticated;

