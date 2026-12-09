-- Flagged clients (2026-12-09).
-- Admin - tables > "Flagged clients": admins flag a client (per company) with a reason from an editable list and an optional
-- note; open flags show on the client card. Tables are reachable only through the functions below (RLS on, no policies).
--   * client_flag_reasons: the admin-editable list ("Payment problem", "Other" to start with). Reasons are deactivated, not
--     deleted, so old flags keep their wording.
--   * client_flags: one row per flag. A client can carry several. "Resolved" keeps the history; delete is for mistakes.
-- Who: admins (role 'admin') and super admins manage; an admin limited to some companies manages only those.
-- Who sees a flag: everyone who may open that client's card (same gate and same agent limit as get_client_card).

create table if not exists public.client_flag_reasons (
  id         serial primary key,
  name       text not null check (length(btrim(name)) > 0),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists client_flag_reasons_name_uq on public.client_flag_reasons (lower(btrim(name)));
insert into public.client_flag_reasons (name) values ('Payment problem'), ('Other') on conflict do nothing;

create table if not exists public.client_flags (
  id          bigserial primary key,
  company     text not null,
  client_id   text not null,
  client_name text,
  reason_id   integer not null references public.client_flag_reasons (id),
  note        text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);
create index if not exists client_flags_client_idx on public.client_flags (company, client_id) where resolved_at is null;

alter table public.client_flag_reasons enable row level security;
alter table public.client_flags enable row level security;
revoke all on public.client_flag_reasons, public.client_flags from anon, authenticated;

-- Gate for the admin functions: null unless super admin or role 'admin' (and active access).
create or replace function public.flags_admin_gate()
 returns dashboard_user_access
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare acc dashboard_user_access;
begin
  acc := get_dashboard_access(auth.uid());
  if acc.user_id is null then return null; end if;
  if not (is_super_admin() or exists (select 1 from user_profiles up where up.id = auth.uid() and up.role = 'admin')) then return null; end if;
  return acc;
end;
$function$;
revoke all on function public.flags_admin_gate() from public, anon, authenticated;
grant execute on function public.flags_admin_gate() to service_role;

-- Reasons list (admin): all reasons with how many flags use each.
create or replace function public.list_client_flag_reasons()
 returns jsonb
 language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if flags_admin_gate() is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'active', r.active,
            'uses', (select count(*) from client_flags f where f.reason_id = r.id)) order by r.id) from client_flag_reasons r), '[]'::jsonb);
end;
$function$;

-- Add (p_id null) or edit a reason. Returns the id, or null when not allowed.
create or replace function public.save_client_flag_reason(p_id integer, p_name text, p_active boolean default true)
 returns integer
 language plpgsql security definer set search_path to 'public'
as $function$
declare v_id integer; v_name text := btrim(coalesce(p_name, ''));
begin
  if flags_admin_gate() is null then return null; end if;
  if v_name = '' then raise exception 'The reason needs a name'; end if;
  if exists (select 1 from client_flag_reasons r where lower(btrim(r.name)) = lower(v_name) and r.id is distinct from p_id) then
    raise exception 'There is already a reason called "%"', v_name;
  end if;
  if p_id is null then
    insert into client_flag_reasons (name, active) values (v_name, coalesce(p_active, true)) returning id into v_id;
  else
    update client_flag_reasons set name = v_name, active = coalesce(p_active, true) where id = p_id returning id into v_id;
  end if;
  return v_id;
end;
$function$;

-- Find a client to flag, by number or name (admin). Only companies the admin may use.
create or replace function public.flag_search_clients(p_company text, p_query text)
 returns jsonb
 language plpgsql stable security definer set search_path to 'public' set statement_timeout to '20s'
as $function$
declare acc dashboard_user_access; q text := btrim(coalesce(p_query, ''));
begin
  acc := flags_admin_gate();
  if acc is null or p_company is null or not (is_super_admin() or p_company = any(coalesce(acc.companies, '{}'::text[]))) then return null; end if;
  if length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('clientId', x.client_id, 'name', x.name) order by x.name)
    from (
      select s.client_id, (array_agg(s.client_name order by s.line_date desc nulls last))[1] as name
      from sales_lines s
      where s.company = p_company and s.client_id is not null
        and (s.client_id ilike q || '%' or s.client_name ilike '%' || q || '%')
      group by s.client_id
      order by s.client_id
      limit 20
    ) x), '[]'::jsonb);
end;
$function$;

-- Flags table (admin). p_status: 'open' (default), 'resolved' or 'all'. p_company null = every company the admin may use.
create or replace function public.list_client_flags(p_company text default null, p_status text default 'open')
 returns jsonb
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare acc dashboard_user_access;
begin
  acc := flags_admin_gate();
  if acc is null then return null; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', f.id, 'company', f.company, 'clientId', f.client_id, 'clientName', f.client_name,
        'reasonId', f.reason_id, 'reason', r.name, 'note', f.note,
        'createdAt', f.created_at, 'createdBy', coalesce(u.name, '—'),
        'resolvedAt', f.resolved_at, 'resolvedBy', ru.name) order by f.created_at desc)
    from client_flags f
    join client_flag_reasons r on r.id = f.reason_id
    left join user_profiles u on u.id = f.created_by
    left join user_profiles ru on ru.id = f.resolved_by
    where (p_company is null or f.company = p_company)
      and (is_super_admin() or f.company = any(coalesce(acc.companies, '{}'::text[])))
      and case p_status when 'resolved' then f.resolved_at is not null when 'all' then true else f.resolved_at is null end
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.add_client_flag(p_company text, p_client_id text, p_client_name text, p_reason_id integer, p_note text default null)
 returns bigint
 language plpgsql security definer set search_path to 'public'
as $function$
declare acc dashboard_user_access; v_id bigint;
begin
  acc := flags_admin_gate();
  if acc is null or p_company is null or not (is_super_admin() or p_company = any(coalesce(acc.companies, '{}'::text[]))) then return null; end if;
  if coalesce(btrim(p_client_id), '') = '' then raise exception 'Choose a client'; end if;
  if not exists (select 1 from client_flag_reasons r where r.id = p_reason_id and r.active) then raise exception 'Choose a flag reason'; end if;
  insert into client_flags (company, client_id, client_name, reason_id, note, created_by)
  values (p_company, btrim(p_client_id), nullif(btrim(coalesce(p_client_name, '')), ''), p_reason_id, nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$function$;

-- Resolve (p_resolved true) or re-open a flag.
create or replace function public.resolve_client_flag(p_id bigint, p_resolved boolean default true)
 returns boolean
 language plpgsql security definer set search_path to 'public'
as $function$
declare acc dashboard_user_access; n int;
begin
  acc := flags_admin_gate();
  if acc is null then return null; end if;
  update client_flags f set resolved_at = case when p_resolved then now() else null end,
                            resolved_by = case when p_resolved then auth.uid() else null end
   where f.id = p_id and (is_super_admin() or f.company = any(coalesce(acc.companies, '{}'::text[])));
  get diagnostics n = row_count;
  return n > 0;
end;
$function$;

-- Delete a flag that was added by mistake.
create or replace function public.delete_client_flag(p_id bigint)
 returns boolean
 language plpgsql security definer set search_path to 'public'
as $function$
declare acc dashboard_user_access; n int;
begin
  acc := flags_admin_gate();
  if acc is null then return null; end if;
  delete from client_flags f where f.id = p_id and (is_super_admin() or f.company = any(coalesce(acc.companies, '{}'::text[])));
  get diagnostics n = row_count;
  return n > 0;
end;
$function$;

-- Open flags of a client, for the client card. Same gate and agent limit as get_client_card: null when the user may not open
-- that card, '[]' when it has no flag. A chain card shows the flags of the member stores the user may see.
create or replace function public.get_client_flags(p_company text, p_client_id text, p_as uuid default null)
 returns jsonb
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare acc dashboard_user_access; lim boolean; members text[]; owner text;
begin
  acc := purchase_cards_gate(p_company, p_as, 'rnd_client_card');
  if acc.user_id is null then return null; end if;
  lim := acc.agents is not null and array_length(acc.agents, 1) is not null;
  if p_client_id like 'chain:%' then
    select coalesce(array_agg(cc.client_id), '{}') into members
    from client_chains cc
    where cc.company = p_company and cc.chain_id = substr(p_client_id, 7)
      and (not lim or cc.client_id in (select o.client_id from client_owner_v(p_company) o where o.agent_id = any(acc.agents)));
    if coalesce(array_length(members, 1), 0) = 0 then return null; end if;
  else
    owner := client_owner_of(p_company, p_client_id);
    if lim and (owner is null or not (owner = any(acc.agents))) then return null; end if;
    members := array[p_client_id];
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', f.id, 'clientId', f.client_id, 'clientName', f.client_name,
             'reason', r.name, 'note', f.note, 'createdAt', f.created_at) order by f.created_at desc)
    from client_flags f join client_flag_reasons r on r.id = f.reason_id
    where f.company = p_company and f.client_id = any(members) and f.resolved_at is null), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_client_flag_reasons(), public.save_client_flag_reason(integer, text, boolean),
  public.flag_search_clients(text, text), public.list_client_flags(text, text),
  public.add_client_flag(text, text, text, integer, text), public.resolve_client_flag(bigint, boolean),
  public.delete_client_flag(bigint), public.get_client_flags(text, text, uuid) from public, anon;
grant execute on function public.list_client_flag_reasons(), public.save_client_flag_reason(integer, text, boolean),
  public.flag_search_clients(text, text), public.list_client_flags(text, text),
  public.add_client_flag(text, text, text, integer, text), public.resolve_client_flag(bigint, boolean),
  public.delete_client_flag(bigint), public.get_client_flags(text, text, uuid) to authenticated;
