-- Stage 4c of the AI brain: approved examples. A thumbs-up on an answer proposes the question as an example; the owner
-- approves (and may edit) it on the admin page; only approved examples are shown to the AI, to teach which tools suit
-- which kind of question. An example holds the QUESTION, the tools that answered it and the owner's note, never the
-- answer itself, so no figures can travel from one user's chat to another's. Only super admins read or change the table.
create table if not exists public.ai_examples (
  id          bigint generated always as identity primary key,
  message_id  bigint unique,                         -- the thumbed-up answer (no foreign key: an approved example outlives a deleted chat)
  question    text not null check (length(btrim(question)) > 0),
  note        text not null default '',              -- owner's guidance: how to answer questions like this
  tools       text[] not null default '{}',          -- tools the answer used
  companies   text[] not null default '{}',
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  asked_by    uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists ai_examples_status_idx on public.ai_examples (status);
alter table public.ai_examples enable row level security;
revoke all on public.ai_examples from anon;
drop policy if exists ai_examples_admin on public.ai_examples;
create policy ai_examples_admin on public.ai_examples for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create or replace function public.ai_examples_touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists ai_examples_touch on public.ai_examples;
create trigger ai_examples_touch before update on public.ai_examples for each row execute function public.ai_examples_touch();

-- Thumbs up -> a pending example (question + tools used). Thumbs removed or changed to down -> the pending one goes away.
create or replace function public.ai_examples_from_feedback() returns trigger
 language plpgsql security definer set search_path to 'public'
as $function$
declare q text; uid uuid; tl text[]; co text[];
begin
  if new.role <> 'assistant' then return new; end if;
  if new.feedback is not distinct from old.feedback then return new; end if;
  if new.feedback = 1 then
    select m.content, c.user_id into q, uid
      from ai_messages m join ai_conversations c on c.id = m.conversation_id
     where m.conversation_id = new.conversation_id and m.role = 'user' and m.id < new.id
     order by m.id desc limit 1;
    tl := coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(new.meta->'tools') = 'array' then new.meta->'tools' else '[]'::jsonb end)), '{}');
    co := coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(new.meta->'companies') = 'array' then new.meta->'companies' else '[]'::jsonb end)), '{}');
    -- an answer that used no tool teaches nothing; the same question already proposed (any status) is not proposed again
    if q is not null and array_length(tl, 1) is not null
       and not exists (select 1 from ai_examples e where lower(btrim(e.question)) = lower(btrim(q))) then
      insert into ai_examples (message_id, question, tools, companies, asked_by) values (new.id, left(btrim(q), 1000), tl, co, uid)
      on conflict (message_id) do nothing;
    end if;
  else
    delete from ai_examples where message_id = new.id and status = 'pending';
  end if;
  return new;
end;
$function$;
revoke all on function public.ai_examples_from_feedback() from public, anon, authenticated;

drop trigger if exists ai_examples_from_feedback on public.ai_messages;
create trigger ai_examples_from_feedback after update of feedback on public.ai_messages
  for each row execute function public.ai_examples_from_feedback();
