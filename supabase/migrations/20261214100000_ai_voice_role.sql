-- Voice input (speech-to-text for the chat mic) becomes its own model role, chosen on the AI settings page like the chat roles.
-- Chat answers are unchanged; only the mic uses a 'voice' model. Voice models are priced per minute of audio.
alter table public.ai_models drop constraint if exists ai_models_role_check;
alter table public.ai_models add constraint ai_models_role_check check (role in ('retrieval', 'analysis', 'router', 'voice'));
alter table public.ai_models add column if not exists price_per_minute numeric(10,5);   -- USD per minute of audio (voice role)

-- Starting rows, all switched off. Check the model id and price on the provider's page before switching on.
insert into public.ai_models (provider_id, model, label, role, price_per_minute, max_tokens, options, fallback_order, notes) values
  ('openai', 'gpt-4o-transcribe',      'GPT-4o Transcribe',      'voice', 0.006, 1, '{}', 10, 'Best accuracy for Hebrew. Check price before switching on.'),
  ('openai', 'gpt-4o-mini-transcribe', 'GPT-4o mini Transcribe', 'voice', 0.003, 1, '{}', 20, 'Cheaper; try it on Hebrew before relying on it.'),
  ('gemini', 'gemini-2.5-flash',       'Gemini 2.5 Flash (voice)', 'voice', 0.002, 1, '{}', 30, 'Estimate; check price before switching on.')
on conflict (provider_id, model, role) do nothing;

update public.ai_models set is_default = true
 where provider_id = 'openai' and model = 'gpt-4o-transcribe' and role = 'voice'
   and not exists (select 1 from public.ai_models where role = 'voice' and is_default);
