-- Admin tables -> AI usage: per user, for five periods (this month, last month, last 3 months, this year, since the beginning):
--   questions = answers the assistant gave (one per question asked in the chat)
--   tokens    = text volume sent to and received from the AI models (input + output), every call, including routing and tests
--   cost      = what those calls cost in USD (from the model prices on the AI settings page)
-- Months and years follow Israel time. Super admins only.
create or replace function public.ai_usage_by_user()
returns table (user_id uuid, user_name text, period text, questions bigint, tokens bigint, cost_usd numeric)
language sql stable security definer set search_path = public as $$
  with now_il as (select (now() at time zone 'Asia/Jerusalem') as n),
  periods(period, from_ts, to_ts) as (
    select 'this_month',    date_trunc('month', n) at time zone 'Asia/Jerusalem',                          'infinity'::timestamptz from now_il union all
    select 'last_month',    (date_trunc('month', n) - interval '1 month') at time zone 'Asia/Jerusalem',   date_trunc('month', n) at time zone 'Asia/Jerusalem' from now_il union all
    select 'last_3_months', (n - interval '3 months') at time zone 'Asia/Jerusalem',                       'infinity'::timestamptz from now_il union all
    select 'year',          date_trunc('year', n) at time zone 'Asia/Jerusalem',                           'infinity'::timestamptz from now_il union all
    select 'all',           '-infinity'::timestamptz,                                                      'infinity'::timestamptz from now_il
  ),
  q as (
    select c.user_id, m.created_at as at from ai_messages m join ai_conversations c on c.id = m.conversation_id where m.role = 'assistant'
  ),
  users as (select distinct u.user_id from (select user_id from q union select user_id from ai_usage where user_id is not null) u)
  select u.user_id, coalesce(p.name, u.user_id::text), pr.period,
         (select count(*) from q where q.user_id = u.user_id and q.at >= pr.from_ts and q.at < pr.to_ts),
         coalesce((select sum(a.tokens_in + a.tokens_out) from ai_usage a where a.user_id = u.user_id and a.at >= pr.from_ts and a.at < pr.to_ts), 0)::bigint,
         coalesce((select sum(a.cost_usd) from ai_usage a where a.user_id = u.user_id and a.at >= pr.from_ts and a.at < pr.to_ts), 0)
    from users u cross join periods pr
    left join user_profiles p on p.id = u.user_id
   where is_super_admin()
   order by 2, pr.period
$$;
revoke all on function public.ai_usage_by_user() from public, anon;
grant execute on function public.ai_usage_by_user() to authenticated;
