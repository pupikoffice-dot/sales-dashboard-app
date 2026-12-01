-- Client card (also chain cards): every year over the SAME months, January up to the last full month of this year
-- (in January: January), so each year can be compared with the year before it like for like.
-- Sales (net of returns) always; cost and covered only for users who may see item costs (else null, no margin shown).
-- Same members / scope / hidden years as get_client_card_margin.

create or replace function public.get_client_same_period(p_company text, p_client_id text, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set statement_timeout to '30s'
as $function$
declare members text[]; acc dashboard_user_access; lim boolean; owner text; thru int; see boolean; res jsonb;
begin
  acc := purchase_cards_gate(p_company, p_as, 'rnd_client_card');
  if acc.user_id is null then return null; end if;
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
  thru := greatest(extract(month from (now() at time zone 'Asia/Jerusalem'))::int - 1, 1);
  see := gm_can_see_cost(acc, p_as);

  with u as (select * from gm_unit_cost(p_company) where see),
  f as (
    select f.year::int as year, f.cash_sold - f.cash_returned as net, f.qty_sold - f.qty_returned as nq, u.unit_cost
    from purchase_facts f
    left join u on u.item_sku = f.item_sku and u.year = f.year
    where f.company = p_company and f.client_id = any(members) and f.month <= thru
      and f.year <> all(coalesce(acc.hidden_years, '{}'::int[]))
  ),
  y as (
    select year, sum(net) as net,
           case when see then sum(nq * unit_cost) end as cost,
           case when see then sum(net) filter (where unit_cost is not null) end as covered
    from f group by year
  )
  select jsonb_build_object(
    'throughMonth', thru,
    'years', coalesce((select jsonb_agg(jsonb_build_object('y', year, 'net', net, 'cost', cost, 'covered', covered) order by year) from y), '[]'::jsonb)
  ) into res;
  return res;
end;
$function$;
revoke all on function public.get_client_same_period(text, text, uuid) from public, anon;
grant execute on function public.get_client_same_period(text, text, uuid) to authenticated;
