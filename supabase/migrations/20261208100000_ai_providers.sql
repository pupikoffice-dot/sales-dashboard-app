-- AI assistant, stage 1: providers, models, limits and usage (owner decisions 2026-12-04).
-- Several AI providers can be switched on or off; each model has a role:
--   retrieval = cheap model for simple data look-ups, analysis = frontier model for heavy analysis,
--   router    = small model that decides which of the two a question needs.
-- Everything starts switched OFF. API keys are never stored here: each provider names the Supabase
-- secret (edge function environment variable) that holds its key; the owner sets the secret.
-- Only super admins can read or change these tables. Usage rows are written by the edge functions
-- with the server key (stage 3).

create table if not exists public.ai_providers (
  id               text primary key,                 -- short code, e.g. 'anthropic'
  label            text not null,
  kind             text not null check (kind in ('anthropic', 'gemini', 'openai_compatible')),
  base_url         text not null,
  key_secret_name  text not null,                    -- name of the Supabase secret holding the API key
  data_in_china    boolean not null default false,   -- data sent to this provider is processed in China
  enabled          boolean not null default false,
  notes            text,
  sort_order       int not null default 100,
  updated_at       timestamptz not null default now(),
  updated_by       uuid
);

create table if not exists public.ai_models (
  id               bigint generated always as identity primary key,
  provider_id      text not null references public.ai_providers(id) on delete cascade,
  model            text not null,                    -- the provider's model id
  label            text not null,
  role             text not null check (role in ('retrieval', 'analysis', 'router')),
  enabled          boolean not null default false,
  is_default       boolean not null default false,   -- first choice for its role (others are fallbacks)
  price_in_per_m   numeric(10,4),                    -- USD per million input tokens
  price_out_per_m  numeric(10,4),                    -- USD per million output tokens
  max_tokens       int not null default 8000,
  options          jsonb not null default '{}'::jsonb, -- provider options, e.g. {"effort":"high"} for Claude
  fallback_order   int not null default 100,
  notes            text,
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  unique (provider_id, model, role)
);
create unique index if not exists ai_models_one_default_per_role on public.ai_models (role) where is_default;

create table if not exists public.ai_limits (
  id                          boolean primary key default true check (id),   -- single row
  questions_per_user_month    int not null default 300,
  analysis_per_user_month     int not null default 40,    -- frontier-model answers per user per month
  analysis_usd_per_user_month numeric(10,2) not null default 20,
  total_usd_month             numeric(10,2) not null default 100,  -- all users, all models
  updated_at                  timestamptz not null default now(),
  updated_by                  uuid
);
insert into public.ai_limits (id) values (true) on conflict (id) do nothing;

create table if not exists public.ai_usage (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  user_id      uuid,
  purpose      text not null,                 -- 'chat', 'router', 'digest', 'test'
  role         text,
  provider_id  text,
  model        text,
  tokens_in    int not null default 0,
  tokens_out   int not null default 0,
  cost_usd     numeric(12,6) not null default 0,
  ok           boolean not null default true,
  error        text
);
create index if not exists ai_usage_at on public.ai_usage (at);
create index if not exists ai_usage_user_at on public.ai_usage (user_id, at);

-- Access: super admins only, through the user's own login. No anonymous access at all.
alter table public.ai_providers enable row level security;
alter table public.ai_models    enable row level security;
alter table public.ai_limits    enable row level security;
alter table public.ai_usage     enable row level security;
revoke all on public.ai_providers, public.ai_models, public.ai_limits, public.ai_usage from anon;

drop policy if exists ai_providers_read on public.ai_providers;
create policy ai_providers_read on public.ai_providers for select to authenticated using (public.is_super_admin());
drop policy if exists ai_providers_write on public.ai_providers;
create policy ai_providers_write on public.ai_providers for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists ai_models_read on public.ai_models;
create policy ai_models_read on public.ai_models for select to authenticated using (public.is_super_admin());
drop policy if exists ai_models_write on public.ai_models;
create policy ai_models_write on public.ai_models for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists ai_limits_read on public.ai_limits;
create policy ai_limits_read on public.ai_limits for select to authenticated using (public.is_super_admin());
drop policy if exists ai_limits_write on public.ai_limits;
create policy ai_limits_write on public.ai_limits for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists ai_usage_read on public.ai_usage;
create policy ai_usage_read on public.ai_usage for select to authenticated using (public.is_super_admin());

-- Make one model the default for its role (swaps atomically; the unique index allows one per role).
create or replace function public.ai_model_make_default(p_model_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  if not is_super_admin() then raise exception 'not allowed'; end if;
  select role into v_role from ai_models where id = p_model_id;
  if v_role is null then raise exception 'model not found'; end if;
  update ai_models set is_default = false, updated_at = now(), updated_by = auth.uid() where role = v_role and is_default and id <> p_model_id;
  update ai_models set is_default = true, updated_at = now(), updated_by = auth.uid() where id = p_model_id;
end $$;
revoke all on function public.ai_model_make_default(bigint) from public, anon;
grant execute on function public.ai_model_make_default(bigint) to authenticated;

-- This month's usage per user and model (super admins only).
create or replace function public.ai_usage_month(p_month date default date_trunc('month', now())::date)
returns table (user_id uuid, user_name text, provider_id text, model text, role text, purpose text,
               calls bigint, tokens_in bigint, tokens_out bigint, cost_usd numeric, errors bigint)
language sql stable security definer set search_path = public as $$
  select u.user_id, coalesce(p.name, u.user_id::text), u.provider_id, u.model, u.role, u.purpose,
         count(*), sum(u.tokens_in), sum(u.tokens_out), sum(u.cost_usd), count(*) filter (where not u.ok)
    from ai_usage u
    left join user_profiles p on p.id = u.user_id
   where is_super_admin()
     and u.at >= p_month and u.at < (p_month + interval '1 month')
   group by 1, 2, 3, 4, 5, 6
   order by sum(u.cost_usd) desc
$$;
revoke all on function public.ai_usage_month(date) from public, anon;
grant execute on function public.ai_usage_month(date) to authenticated;

-- Starting rows: all OFF. Prices are USD per million tokens; non-Anthropic ids and prices are
-- best-known values at build time and are editable on the AI settings page (check before switching on).
insert into public.ai_providers (id, label, kind, base_url, key_secret_name, data_in_china, notes, sort_order) values
  ('anthropic',  'Anthropic (Claude)',            'anthropic',         'https://api.anthropic.com/v1',                          'ANTHROPIC_API_KEY',  false, 'US company. API data is not used for training by default.', 10),
  ('gemini',     'Google Gemini',                 'gemini',            'https://generativelanguage.googleapis.com/v1beta',      'GEMINI_API_KEY',     false, 'Paid tier: data not used for training.', 20),
  ('openai',     'OpenAI',                        'openai_compatible', 'https://api.openai.com/v1',                             'OPENAI_API_KEY',     false, null, 30),
  ('openrouter', 'OpenRouter (open models, Western hosts)', 'openai_compatible', 'https://openrouter.ai/api/v1',               'OPENROUTER_API_KEY', false, 'Runs open models (DeepSeek, Qwen, Kimi) on US/EU hosts. Check each model''s host settings in OpenRouter.', 40),
  ('deepseek',   'DeepSeek (direct)',             'openai_compatible', 'https://api.deepseek.com/v1',                           'DEEPSEEK_API_KEY',   true,  'Data processed in China.', 50),
  ('qwen',       'Qwen / Alibaba DashScope (direct)', 'openai_compatible', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'DASHSCOPE_API_KEY', true, 'Alibaba Cloud; data may be processed in China.', 60)
on conflict (id) do nothing;

insert into public.ai_models (provider_id, model, label, role, price_in_per_m, price_out_per_m, max_tokens, options, fallback_order, notes) values
  ('anthropic',  'claude-opus-5-5',            'Claude Opus 5.5',      'analysis',  4.00, 20.00, 16000, '{"effort":"high"}', 10, null),
  ('anthropic',  'claude-sonnet-5-5',          'Claude Sonnet 5.5',    'analysis',  2.00, 10.00, 16000, '{"effort":"medium"}', 20, null),
  ('anthropic',  'claude-haiku-5-5',           'Claude Haiku 5.5',     'retrieval', 0.10,  0.50,  8000, '{"effort":"low"}', 10, null),
  ('anthropic',  'claude-haiku-5-5',           'Claude Haiku 5.5',     'router',    0.10,  0.50,  1000, '{"effort":"low"}', 10, null),
  ('gemini',     'gemini-2.5-flash',           'Gemini 2.5 Flash',     'retrieval', 0.30,  2.50,  8000, '{}', 20, 'Check the current model list before switching on.'),
  ('gemini',     'gemini-2.5-pro',             'Gemini 2.5 Pro',       'analysis',  1.25, 10.00, 16000, '{}', 30, 'Check the current model list before switching on.'),
  ('openai',     'gpt-5-mini',                 'GPT-5 mini',           'retrieval', 0.25,  2.00,  8000, '{}', 30, 'Check model id and price before switching on.'),
  ('openrouter', 'deepseek/deepseek-chat',     'DeepSeek (OpenRouter)', 'retrieval', 0.30,  1.20,  8000, '{}', 40, 'Estimate; check model id and price before switching on.'),
  ('openrouter', 'qwen/qwen3-235b-a22b-2507',  'Qwen3 235B (OpenRouter)', 'retrieval', 0.15, 0.60, 8000, '{}', 50, 'Estimate; check model id and price before switching on.'),
  ('openrouter', 'moonshotai/kimi-k2',         'Kimi K2 (OpenRouter)', 'retrieval', 0.60,  2.50,  8000, '{}', 60, 'Estimate; check model id and price before switching on.'),
  ('deepseek',   'deepseek-chat',              'DeepSeek chat (direct)', 'retrieval', 0.27, 1.10,  8000, '{}', 70, 'Estimate; check model id and price before switching on.'),
  ('qwen',       'qwen-plus',                  'Qwen Plus (direct)',   'retrieval', 0.40,  1.20,  8000, '{}', 80, 'Estimate; check model id and price before switching on.')
on conflict (provider_id, model, role) do nothing;

-- Suggested defaults (still switched off until the owner enables provider and model).
update public.ai_models set is_default = true
 where (provider_id, model, role) in (('anthropic','claude-opus-5-5','analysis'), ('anthropic','claude-haiku-5-5','retrieval'), ('anthropic','claude-haiku-5-5','router'))
   and not exists (select 1 from public.ai_models m2 where m2.is_default and m2.role = ai_models.role);
