-- Weekly price check for AI models. A function reads OpenRouter's public price list and writes SUGGESTIONS here;
-- nothing changes in ai_models until a super admin applies a suggestion on the AI settings page.
create table if not exists public.ai_price_suggestions (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('change', 'cheaper', 'unmatched')),
  model_id    bigint not null references public.ai_models(id) on delete cascade,   -- our model the suggestion is about
  old_in      numeric(12,4), old_out numeric(12,4),                                 -- our current prices, USD per million tokens
  new_in      numeric(12,4), new_out numeric(12,4),                                 -- suggested prices (kind=change) or the alternative's prices (kind=cheaper)
  alt_model   text,                                                                 -- kind=cheaper: the alternative's id on OpenRouter
  note        text,
  status      text not null default 'pending' check (status in ('pending', 'applied', 'dismissed')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid
);
create index if not exists ai_price_suggestions_pending on public.ai_price_suggestions (status, created_at desc);

create table if not exists public.ai_price_checks (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  ok         boolean not null,
  source     text not null default 'openrouter',
  models_seen int,
  changes    int not null default 0,
  cheaper    int not null default 0,
  error      text
);

alter table public.ai_price_suggestions enable row level security;
alter table public.ai_price_checks enable row level security;
revoke all on public.ai_price_suggestions, public.ai_price_checks from anon;
drop policy if exists ai_price_suggestions_read on public.ai_price_suggestions;
create policy ai_price_suggestions_read on public.ai_price_suggestions for select to authenticated using (public.is_super_admin());
drop policy if exists ai_price_suggestions_dismiss on public.ai_price_suggestions;
create policy ai_price_suggestions_dismiss on public.ai_price_suggestions for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists ai_price_checks_read on public.ai_price_checks;
create policy ai_price_checks_read on public.ai_price_checks for select to authenticated using (public.is_super_admin());
grant select, update on public.ai_price_suggestions to authenticated;
grant select on public.ai_price_checks to authenticated;
-- writes by the ai-price-check function use the service role

-- Apply a price-change suggestion: copies the suggested prices onto the model. Super admin only.
create or replace function public.ai_apply_price_suggestion(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare s ai_price_suggestions;
begin
  if not public.is_super_admin() then raise exception 'not allowed'; end if;
  select * into s from ai_price_suggestions where id = p_id and status = 'pending' and kind = 'change';
  if not found then raise exception 'no pending price change with that id'; end if;
  update ai_models set price_in_per_m = s.new_in, price_out_per_m = s.new_out, updated_at = now(), updated_by = auth.uid() where id = s.model_id;
  update ai_price_suggestions set status = 'applied', decided_at = now(), decided_by = auth.uid() where id = p_id;
end $$;
revoke all on function public.ai_apply_price_suggestion(bigint) from public, anon;
grant execute on function public.ai_apply_price_suggestion(bigint) to authenticated;

-- Weekly, Monday 04:00 UTC. Same vault pattern as data-health-check; per project, before applying:
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1/ai-price-check', 'ai_price_check_url');
-- (the anon key secret 'data_health_anon_key' already exists). The function itself refuses to run twice within 6 days for the schedule.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'ai-price-check';
select cron.schedule('ai-price-check', '0 4 * * 1', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'ai_price_check_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'data_health_anon_key')),
    body := '{"cron":true}'::jsonb,
    timeout_milliseconds := 60000);
$job$);
