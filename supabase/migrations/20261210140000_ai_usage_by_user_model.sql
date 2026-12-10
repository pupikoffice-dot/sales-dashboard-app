-- Admin tables -> AI usage: the same five periods, split per user AND per AI model.
--   calls  = AI calls made with that model (one question can use several: routing, tool look-ups, the answer)
--   tokens = text volume sent to and received from that model; cost = USD from the model prices
-- Months and years follow Israel time. Super admins only.
create or replace function public.ai_usage_by_user_model()
returns table (user_id uuid, user_name text, model text, period text, calls bigint, tokens bigint, cost_usd numeric)
language sql stable security definer set search_path = public as $$
  with now_il as (select (now() at time zone 'Asia/Jerusalem') as n),
  periods(period, from_ts, to_ts) as (
    select 'this_month',    date_trunc('month', n) at time zone 'Asia/Jerusalem',                          'infinity'::timestamptz from now_il union all
    select 'last_month',    (date_trunc('month', n) - interval '1 month') at time zone 'Asia/Jerusalem',   date_trunc('month', n) at time zone 'Asia/Jerusalem' from now_il union all
    select 'last_3_months', (n - interval '3 months') at time zone 'Asia/Jerusalem',                       'infinity'::timestamptz from now_il union all
    select 'year',          date_trunc('year', n) at time zone 'Asia/Jerusalem',                           'infinity'::timestamptz from now_il union all
    select 'all',           '-infinity'::timestamptz,                                                      'infinity'::timestamptz from now_il
  ),
  um as (select distinct a.user_id, coalesce(a.model, '?') as model from ai_usage a where a.user_id is not null)
  select um.user_id, coalesce(p.name, um.user_id::text), um.model, pr.period,
         (select count(*) from ai_usage a where a.user_id = um.user_id and coalesce(a.model,'?') = um.model and a.at >= pr.from_ts and a.at < pr.to_ts),
         coalesce((select sum(a.tokens_in + a.tokens_out) from ai_usage a where a.user_id = um.user_id and coalesce(a.model,'?') = um.model and a.at >= pr.from_ts and a.at < pr.to_ts), 0)::bigint,
         coalesce((select sum(a.cost_usd) from ai_usage a where a.user_id = um.user_id and coalesce(a.model,'?') = um.model and a.at >= pr.from_ts and a.at < pr.to_ts), 0)
    from um cross join periods pr
    left join user_profiles p on p.id = um.user_id
   where is_super_admin()
   order by 2, 3, pr.period
$$;
revoke all on function public.ai_usage_by_user_model() from public, anon;
grant execute on function public.ai_usage_by_user_model() to authenticated;
