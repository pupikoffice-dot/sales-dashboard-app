-- Flagged clients: free-text "Status" per flag (2026-12-10).
-- status_text: where the case stands right now, in words (e.g. "waiting for a new cheque"). Separate from open/resolved.

alter table public.client_flags add column if not exists status_text text;

-- add_client_flag gets a 7th optional parameter; drop the 6-argument version so calls stay unambiguous.
drop function if exists public.add_client_flag(text, text, text, integer, text, text);
create or replace function public.add_client_flag(p_company text, p_client_id text, p_client_name text, p_reason_id integer,
                                                  p_note text default null, p_check_name text default null, p_status_text text default null)
 returns bigint
 language plpgsql security definer set search_path to 'public'
as $function$
declare acc dashboard_user_access; v_id bigint;
begin
  acc := flags_admin_gate();
  if acc is null or p_company is null or not (is_super_admin() or p_company = any(coalesce(acc.companies, '{}'::text[]))) then return null; end if;
  if coalesce(btrim(p_client_id), '') = '' then raise exception 'Choose a client'; end if;
  if not exists (select 1 from client_flag_reasons r where r.id = p_reason_id and r.active) then raise exception 'Choose a flag reason'; end if;
  insert into client_flags (company, client_id, client_name, reason_id, note, check_name, status_text, created_by)
  values (p_company, btrim(p_client_id), nullif(btrim(coalesce(p_client_name, '')), ''), p_reason_id,
          nullif(btrim(coalesce(p_note, '')), ''), nullif(btrim(coalesce(p_check_name, '')), ''),
          nullif(btrim(coalesce(p_status_text, '')), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$function$;

-- Edit a flag: 5th parameter = status text. Drop the 4-argument version.
drop function if exists public.update_client_flag(bigint, integer, text, text);
create or replace function public.update_client_flag(p_id bigint, p_reason_id integer, p_note text default null,
                                                     p_check_name text default null, p_status_text text default null)
 returns boolean
 language plpgsql security definer set search_path to 'public'
as $function$
declare acc dashboard_user_access; n int;
begin
  acc := flags_admin_gate();
  if acc is null then return null; end if;
  if not exists (select 1 from client_flag_reasons r where r.id = p_reason_id
                   and (r.active or r.id = (select f.reason_id from client_flags f where f.id = p_id))) then
    raise exception 'Choose a flag reason';
  end if;
  update client_flags f set reason_id = p_reason_id,
                            note = nullif(btrim(coalesce(p_note, '')), ''),
                            check_name = nullif(btrim(coalesce(p_check_name, '')), ''),
                            status_text = nullif(btrim(coalesce(p_status_text, '')), '')
   where f.id = p_id and (is_super_admin() or f.company = any(coalesce(acc.companies, '{}'::text[])));
  get diagnostics n = row_count;
  return n > 0;
end;
$function$;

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
        'id', f.id, 'company', f.company, 'clientId', f.client_id, 'clientName', f.client_name, 'checkName', f.check_name,
        'statusText', f.status_text,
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
    select jsonb_agg(jsonb_build_object('id', f.id, 'clientId', f.client_id, 'clientName', f.client_name, 'checkName', f.check_name,
             'statusText', f.status_text,
             'reason', r.name, 'note', f.note, 'createdAt', f.created_at) order by f.created_at desc)
    from client_flags f join client_flag_reasons r on r.id = f.reason_id
    where f.company = p_company and f.client_id = any(members) and f.resolved_at is null), '[]'::jsonb);
end;
$function$;

revoke all on function public.add_client_flag(text, text, text, integer, text, text, text), public.update_client_flag(bigint, integer, text, text, text),
  public.list_client_flags(text, text), public.get_client_flags(text, text, uuid) from public, anon;
grant execute on function public.add_client_flag(text, text, text, integer, text, text, text), public.update_client_flag(bigint, integer, text, text, text),
  public.list_client_flags(text, text), public.get_client_flags(text, text, uuid) to authenticated;
