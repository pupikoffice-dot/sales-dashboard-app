-- Open customer debt for the AI assistant. Same rows and rules as the dashboard's debt figure
-- (get_dashboard_aux debtRows + src/lib/debtMetrics.ts): the caller's companies and agent limit, client numbers only,
-- old debt + dated month amounts. Also requires the Oversight "debt" card right, which the dashboard checks in the page.
create or replace function public.ai_customer_debt(
  p_company text, p_client text default null, p_agent text default null, p_limit integer default 20)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '15s'
as $function$
declare acc dashboard_user_access; res jsonb; v_like text;
begin
  acc := ai_gate();
  if acc.user_id is null or p_company is null or not (p_company = any(acc.companies)) then return null; end if;
  if not (is_super_admin() or 'debt' = any(coalesce(acc.oversite_modules, '{}'::text[]))) then return null; end if;
  -- the client filter is plain text: % and _ typed by a user are not wildcards
  if not exists (select 1 from client_debt_lines where company = p_company) then
    return jsonb_build_object('company', p_company, 'noData', true,
      'note', 'No debt data is loaded for this company. This does not mean nobody owes money: say the figure is not available.');
  end if;
  v_like := '%' || replace(replace(replace(btrim(coalesce(p_client, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';

  with lines as (
    select erp_client_id, coalesce(agent_erp_id, '') as agent, client_name, amount, note, bucket_date
      from client_debt_lines
     where company = p_company
       and erp_client_id ~ '^\d+$' and erp_client_id::numeric > 0
       and coalesce(agent_erp_id, '') <> '*'
       and (acc.agents is null or array_length(acc.agents, 1) is null or agent_erp_id = any(acc.agents))
       and (note = 'old' or bucket_date is not null)
       and (nullif(btrim(p_agent), '') is null or agent_erp_id = btrim(p_agent))
       and (nullif(btrim(p_client), '') is null or erp_client_id = btrim(p_client) or client_name ilike v_like)
  ),
  clients as (
    select erp_client_id, agent, max(client_name) as name,
           coalesce(sum(amount), 0) as total,
           coalesce(sum(amount) filter (where note = 'old'), 0) as old_debt
      from lines group by erp_client_id, agent
  ),
  top as (
    select * from clients order by total desc, erp_client_id
     limit greatest(1, least(coalesce(p_limit, 20), 100))
  )
  select jsonb_build_object(
    'company', p_company,
    'asOf', jsonb_build_object(
      'fileDate', (select to_char(file_date, 'YYYY-MM-DD') from debt_meta where company = p_company),
      'loaded', (select to_char(max(synced_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI')
                   from client_debt_lines where company = p_company)),
    'total', (select coalesce(sum(total), 0) from clients),
    'oldDebt', (select coalesce(sum(old_debt), 0) from clients),
    'clientCount', (select count(distinct erp_client_id) from clients),
    'months', (select coalesce(jsonb_agg(jsonb_build_object('month', m, 'amount', a) order by m), '[]'::jsonb)
                 from (select to_char(bucket_date, 'YYYY-MM') as m, sum(amount) as a from lines
                        where note is distinct from 'old' group by 1) x),
    'byAgent', (select coalesce(jsonb_agg(jsonb_build_object('agent', agent, 'total', t, 'oldDebt', o) order by t desc), '[]'::jsonb)
                  from (select agent, sum(total) as t, sum(old_debt) as o from clients group by agent) y),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object(
                  'client', c.erp_client_id, 'name', c.name, 'agent', c.agent, 'total', c.total, 'oldDebt', c.old_debt,
                  'months', (select coalesce(jsonb_agg(jsonb_build_object('month', m, 'amount', a) order by m), '[]'::jsonb)
                               from (select to_char(l.bucket_date, 'YYYY-MM') as m, sum(l.amount) as a from lines l
                                      where l.erp_client_id = c.erp_client_id and l.agent = c.agent
                                        and l.note is distinct from 'old' group by 1) z)
                ) order by c.total desc, c.erp_client_id), '[]'::jsonb) from top c)
  ) into res;
  -- a filter that finds nothing must not read as "owes nothing"; same wording whether the client is unknown or not theirs
  if (res->>'clientCount')::int = 0 and (nullif(btrim(p_client), '') is not null or nullif(btrim(p_agent), '') is not null) then
    res := res || jsonb_build_object('noMatch', true,
      'note', 'No debt rows match this filter. This does not prove the debt is zero: check the client with find_clients, and it may be outside what this user can see.');
  end if;
  return res;
end;
$function$;
revoke all on function public.ai_customer_debt(text, text, text, integer) from public, anon;
grant execute on function public.ai_customer_debt(text, text, text, integer) to authenticated;
