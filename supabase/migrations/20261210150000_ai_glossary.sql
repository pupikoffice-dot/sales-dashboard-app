-- Stage 4a of the AI brain: the glossary. Business terms and rules the owner writes once; the chat adds the switched-on
-- entries to the AI's instructions. Rules, not data: only super admins read or change the table; the chat function reads it
-- with the service key and passes the text to the model.
create table if not exists public.ai_glossary (
  id          bigint generated always as identity primary key,
  term        text not null check (length(btrim(term)) > 0),
  meaning     text not null check (length(btrim(meaning)) > 0),
  enabled     boolean not null default true,
  created_by  uuid default auth.uid(),
  updated_at  timestamptz not null default now()
);
alter table public.ai_glossary enable row level security;
revoke all on public.ai_glossary from anon;
drop policy if exists ai_glossary_admin on public.ai_glossary;
create policy ai_glossary_admin on public.ai_glossary for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
create or replace function public.ai_glossary_touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists ai_glossary_touch on public.ai_glossary;
create trigger ai_glossary_touch before update on public.ai_glossary for each row execute function public.ai_glossary_touch();
