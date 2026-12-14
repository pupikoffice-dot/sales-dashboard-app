-- Talk mode: spoken answers (text-to-speech) become their own model role, chosen on the AI settings page like voice input.
-- Also records how long each AI call took, so slow steps can be found.
alter table public.ai_models drop constraint if exists ai_models_role_check;
alter table public.ai_models add constraint ai_models_role_check check (role in ('retrieval', 'analysis', 'router', 'voice', 'speech'));
alter table public.ai_usage add column if not exists ms int;   -- milliseconds the call took (null = not measured)

-- Starting row, switched off. Check the model id and price on the provider's page before switching on.
-- options.voice = the provider's voice name.
insert into public.ai_models (provider_id, model, label, role, price_per_minute, max_tokens, options, fallback_order, notes) values
  ('openai', 'gpt-4o-mini-tts', 'GPT-4o mini TTS', 'speech', 0.015, 1, '{"voice":"coral"}', 10, 'Reads talk-mode answers aloud (Hebrew and English). Price is an estimate per minute of speech; check before switching on.')
on conflict (provider_id, model, role) do nothing;

update public.ai_models set is_default = true
 where provider_id = 'openai' and model = 'gpt-4o-mini-tts' and role = 'speech'
   and not exists (select 1 from public.ai_models where role = 'speech' and is_default);
