-- AI assistant, stage 3: saved conversations.
-- Each user sees only their own conversations; a super admin can read all (for review). The chat function writes
-- with the server key after it has checked the caller; the only thing a user may change himself is the thumbs
-- up / down on an answer of his own conversation.

create table if not exists public.ai_conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  title       text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists ai_conversations_user_idx on public.ai_conversations (user_id, updated_at desc);

create table if not exists public.ai_messages (
  id               bigint generated always as identity primary key,
  conversation_id  uuid not null references public.ai_conversations(id) on delete cascade,
  role             text not null check (role in ('user', 'assistant')),
  content          text not null,
  meta             jsonb not null default '{}'::jsonb,   -- assistant: model, provider, mode, cost_usd, tokens, tools used
  feedback         smallint check (feedback in (-1, 1)),
  created_at       timestamptz not null default now()
);
create index if not exists ai_messages_conv_idx on public.ai_messages (conversation_id, id);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

drop policy if exists ai_conversations_read on public.ai_conversations;
create policy ai_conversations_read on public.ai_conversations for select to authenticated
  using (user_id = auth.uid() or is_super_admin());
drop policy if exists ai_conversations_delete on public.ai_conversations;
create policy ai_conversations_delete on public.ai_conversations for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists ai_messages_read on public.ai_messages;
create policy ai_messages_read on public.ai_messages for select to authenticated
  using (exists (select 1 from public.ai_conversations c where c.id = conversation_id and (c.user_id = auth.uid() or is_super_admin())));
drop policy if exists ai_messages_feedback on public.ai_messages;
create policy ai_messages_feedback on public.ai_messages for update to authenticated
  using (role = 'assistant' and exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = auth.uid()))
  with check (role = 'assistant' and exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = auth.uid()));

revoke all on public.ai_conversations, public.ai_messages from anon, authenticated;
grant select, delete on public.ai_conversations to authenticated;
grant select on public.ai_messages to authenticated;
grant update (feedback) on public.ai_messages to authenticated;
