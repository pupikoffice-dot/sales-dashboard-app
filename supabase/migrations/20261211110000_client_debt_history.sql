-- Debt history: client_debt_lines only ever holds the latest sync, so "is this client's debt rising?" cannot be answered.
-- Every night a copy of the current figures is kept here, one set per day. Later digests can compare days.
-- Locked table: no policies and no grants, only the security-definer function below (and the service key) can touch it.
-- synced_at keeps when the figures were last refreshed from the ERP, so a stale day can be told apart.
create table if not exists public.client_debt_history (
  snap_date     date not null,
  company       text not null,
  erp_client_id text not null,
  debt_month    smallint not null,
  client_name   text,
  agent_erp_id  text,
  amount        numeric not null,
  synced_at     timestamptz,
  primary key (snap_date, company, erp_client_id, debt_month)
);
create index if not exists client_debt_history_client on public.client_debt_history (company, erp_client_id, snap_date);
alter table public.client_debt_history enable row level security;
revoke all on public.client_debt_history from anon, authenticated;

create or replace function public.snapshot_client_debt(p_date date default current_date)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n int;
begin
  insert into client_debt_history (snap_date, company, erp_client_id, debt_month, client_name, agent_erp_id, amount, synced_at)
  select p_date, company, erp_client_id, debt_month, max(client_name), (array_agg(agent_erp_id order by id desc))[1], sum(amount), max(synced_at)
    from client_debt_lines
   where erp_client_id is not null and debt_month is not null
   group by company, erp_client_id, debt_month
  on conflict (snap_date, company, erp_client_id, debt_month)
  do update set client_name = excluded.client_name, agent_erp_id = excluded.agent_erp_id, amount = excluded.amount, synced_at = excluded.synced_at;
  get diagnostics n = row_count;
  return n;
end;
$function$;
revoke all on function public.snapshot_client_debt(date) from public, anon, authenticated;
grant execute on function public.snapshot_client_debt(date) to service_role;

-- Every night at 23:30 UTC (after the day's ERP sync).
select cron.unschedule('snapshot-client-debt') where exists (select 1 from cron.job where jobname = 'snapshot-client-debt');
select cron.schedule('snapshot-client-debt', '30 23 * * *', $$select public.snapshot_client_debt()$$);
