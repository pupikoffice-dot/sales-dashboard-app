-- Category rules, step 4: what signed-in users can call. Permission split: upload and exemptions need
-- cc_can_approve(); approving a suggestion and pre-sale need cc_can_write().

create or replace function public.cr_require(p_company text)
 returns void
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare acc dashboard_user_access;
begin
  acc := cc_gate();
  if acc.user_id is null or not coalesce(p_company = any(acc.companies), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from item_category_settings where company = p_company) then
    raise exception 'no category rules for this company' using errcode = '22023';
  end if;
end;
$function$;
revoke all on function public.cr_require(text) from public, anon, authenticated;

create or replace function public.get_category_rules()
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '60s'
as $function$
declare
  acc dashboard_user_access;
  cos text[];
  v_in boolean;
begin
  acc := cc_gate();
  v_in := acc.user_id is not null;
  cos := case when v_in then array(select s.company from item_category_settings s where s.company = any(acc.companies) order by 1)
              else '{}'::text[] end;

  return (
    with stock as (
      select company, sku, sum(qty_on_hand) as qty, max(name) as name from inventory where company = any(cos) group by 1, 2
    ),
    act as (
      select a.company, a.sku, a.action, a.status, jsonb_build_object(
               'id', a.id, 'co', a.company, 'sku', a.sku, 'name', coalesce(nullif(p.name, ''), s.name, ''), 'wms', coalesce(s.qty, 0),
               'code', a.to_code, 'category', a.to_category, 'from', a.from_category, 'source', a.source,
               'createdAt', a.created_at, 'lastStockAt', st.last_stock_at) as j
      from item_category_actions a
      left join item_pricing p on p.company = a.company and p.sku = a.sku
      left join stock s on s.company = a.company and s.sku = a.sku
      left join item_category_state st on st.company = a.company and st.sku = a.sku
      where a.company = any(cos) and a.status in ('pending', 'proposed')
    ),
    inq as (
      select c.co, t.sku, t.name, t.qty, t.old_category
      from unnest(cos) c(co) cross join lateral cc_targets(c.co) t
      where t.bucket = 'inquiry'
    ),
    num as (
      select distinct on (company, code) company, code, name from item_category_numbers
      where company = any(cos) order by company, code, last_seen_at desc, name
    ),
    keep as (
      select e.id, e.company, 'exemption'::text as tbl, e.report as kind, e.match, e.value, e.note, e.created_at, e.created_by
      from item_category_exemptions e where e.company = any(cos) and e.removed_at is null
      union all
      select m.id, m.company, 'mark', case when m.kind = 'presale' then 'presale' else 'both' end, 'item', m.sku, m.note, m.created_at, m.created_by
      from item_category_marks m where m.company = any(cos) and m.cleared_at is null
    )
    select jsonb_build_object(
      'rulesCompanies', to_jsonb(cos),
      'canWrite', v_in and cc_can_write(),
      'canApprove', v_in and cc_can_approve(),
      'stockSnapshot', (select min(r.stock_snapshot) from item_category_runs r where r.company = any(cos)),
      'update', coalesce((select jsonb_agg(j order by company, sku) from act where status = 'pending' and action = 'RESTORE'), '[]'::jsonb),
      'proposals', coalesce((select jsonb_agg(j order by company, sku) from act where status = 'proposed'), '[]'::jsonb),
      'removals', coalesce((select jsonb_agg(j order by company, sku) from act where status = 'pending' and action = 'CLEAR'), '[]'::jsonb),
      'inquiry', coalesce((select jsonb_agg(jsonb_build_object('co', co, 'sku', sku, 'name', name, 'wms', qty, 'oldCategory', old_category) order by co, sku) from inq), '[]'::jsonb),
      'numbers', coalesce((select jsonb_agg(jsonb_build_object('co', company, 'code', code, 'name', name) order by company, name, code) from num), '[]'::jsonb),
      'keeps', coalesce((
        select jsonb_agg(jsonb_build_object('id', k.id, 'co', k.company, 'table', k.tbl, 'kind', k.kind, 'match', k.match, 'value', k.value,
                 'note', k.note, 'createdAt', k.created_at, 'by', coalesce(u.name, u.email)) order by k.company, k.match desc, k.value)
        from keep k left join user_profiles u on u.id = k.created_by), '[]'::jsonb)
    )
  );
end;
$function$;
revoke all on function public.get_category_rules() from public, anon;
grant execute on function public.get_category_rules() to authenticated;

create or replace function public.category_rules_decide(p_company text, p_ids bigint[], p_decision text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
 set statement_timeout to '30s'
as $function$
declare n int;
begin
  perform cr_require(p_company);
  if not cc_can_write() then raise exception 'no permission to change categories' using errcode = '42501'; end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'bad decision' using errcode = '22023';
  end if;
  with x as (
    update item_category_actions set status = case when p_decision = 'approve' then 'pending' else 'rejected' end,
      origin = 'decision', decided_by = auth.uid(), decided_at = now(), updated_at = now()
    where company = p_company and status = 'proposed' and id = any(p_ids)
    returning id, sku
  )
  insert into item_category_log (company, sku, event, by_user, detail)
  select p_company, sku, 'proposal_' || p_decision, auth.uid(), jsonb_build_object('action_id', id) from x;
  get diagnostics n = row_count;
  return jsonb_build_object('done', n, 'skipped', coalesce(array_length(p_ids, 1), 0) - n);
end;
$function$;
revoke all on function public.category_rules_decide(text, bigint[], text) from public, anon;
grant execute on function public.category_rules_decide(text, bigint[], text) to authenticated;

create or replace function public.category_rules_add_keep(p_company text, p_kind text, p_match text, p_value text, p_note text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
 set statement_timeout to '30s'
as $function$
declare
  v_value text := btrim(coalesce(p_value, ''));
  v_sku   text;
  n       int;
  m       int;
begin
  perform cr_require(p_company);
  if not cc_can_write() then raise exception 'no permission to change categories' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('add', 'remove', 'both', 'presale') or p_match is null or p_match not in ('item', 'prefix') or v_value = '' then
    raise exception 'bad rule' using errcode = '22023';
  end if;
  -- the item number as the files write it
  if p_match = 'item' then
    select x.sku into v_sku from (
      select sku from inventory where company = p_company and upper(btrim(sku)) = upper(v_value)
      union all
      select sku from item_catalog where company = p_company and upper(btrim(sku)) = upper(v_value)
    ) x limit 1;
  end if;

  if p_kind = 'presale' then
    if p_match <> 'item' then raise exception 'pre-sale is marked per item' using errcode = '22023'; end if;
    v_sku := coalesce(v_sku, v_value);
    -- a mark ends when stock arrives, so on an item with stock it would vanish at the next run
    if (select coalesce(sum(qty_on_hand), 0) from inventory where company = p_company and sku = v_sku) > 0 then
      raise exception 'item has stock; pre-sale applies only to items without stock' using errcode = '22023';
    end if;
    insert into item_category_marks (company, sku, kind, note, created_by)
    values (p_company, v_sku, 'presale', nullif(btrim(p_note), ''), auth.uid())
    on conflict do nothing;
  else
    if not cc_can_approve() then raise exception 'only admins can change exemptions' using errcode = '42501'; end if;
    insert into item_category_exemptions (company, report, match, value, note, created_by)
    values (p_company, p_kind, p_match, v_value, nullif(btrim(p_note), ''), auth.uid())
    on conflict do nothing;
  end if;
  get diagnostics n = row_count;

  with x as (
    update item_category_actions a set status = 'cancelled', updated_at = now(), last_error = 'cancelled: item is now kept'
    where a.company = p_company and a.status in ('pending', 'proposed')
      and ((a.action = 'RESTORE' and cc_is_exempt(p_company, a.sku, 'add'))
        or (a.action = 'CLEAR' and (cc_is_exempt(p_company, a.sku, 'remove')
              or exists (select 1 from item_category_marks k where k.company = p_company and k.sku = a.sku and k.kind = 'presale' and k.cleared_at is null))))
    returning a.sku, a.id
  )
  insert into item_category_log (company, sku, event, by_user, detail)
  select p_company, sku, 'action_cancelled', auth.uid(), jsonb_build_object('action_id', id, 'why', 'item is now kept') from x;
  get diagnostics m = row_count;

  insert into item_category_log (company, sku, event, by_user, detail)
  values (p_company, v_sku, 'keep_added', auth.uid(), jsonb_build_object('kind', p_kind, 'match', p_match, 'value', v_value));
  return jsonb_build_object('done', n, 'cancelled', m);
end;
$function$;
revoke all on function public.category_rules_add_keep(text, text, text, text, text) from public, anon;
grant execute on function public.category_rules_add_keep(text, text, text, text, text) to authenticated;

create or replace function public.category_rules_remove_keep(p_company text, p_table text, p_id bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
 set statement_timeout to '30s'
as $function$
declare
  v_kind text;
  n int := 0;
begin
  perform cr_require(p_company);
  if not cc_can_write() then raise exception 'no permission to change categories' using errcode = '42501'; end if;
  if p_table = 'exemption' then
    if not cc_can_approve() then raise exception 'only admins can change exemptions' using errcode = '42501'; end if;
    update item_category_exemptions set removed_at = now(), removed_by = auth.uid()
    where id = p_id and company = p_company and removed_at is null;
    get diagnostics n = row_count;
  elsif p_table = 'mark' then
    select kind into v_kind from item_category_marks where id = p_id and company = p_company and cleared_at is null;
    if found then
      if v_kind <> 'presale' and not cc_can_approve() then
        raise exception 'only admins can change exemptions' using errcode = '42501';
      end if;
      update item_category_marks set cleared_at = now(), cleared_by = auth.uid(), cleared_reason = 'removed' where id = p_id;
      get diagnostics n = row_count;
    end if;
  else
    raise exception 'bad table' using errcode = '22023';
  end if;
  if n > 0 then
    insert into item_category_log (company, event, by_user, detail)
    values (p_company, 'keep_removed', auth.uid(), jsonb_build_object('table', p_table, 'id', p_id));
  end if;
  return jsonb_build_object('done', n);
end;
$function$;
revoke all on function public.category_rules_remove_keep(text, text, bigint) from public, anon;
grant execute on function public.category_rules_remove_keep(text, text, bigint) to authenticated;

-- The returned inquiry file. A person typed these, so they do not wait for the large-batch hold.
create or replace function public.category_rules_upload(p_company text, p_rows jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
 set statement_timeout to '60s'
as $function$
declare
  v_limit    int;
  v_low      text[];
  v_cat_max  timestamptz;
  v_accepted int;
  v_later    int;
  v_rejected jsonb;
begin
  perform cr_require(p_company);
  if not cc_can_approve() then raise exception 'only admins can upload category numbers' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'expected at most 2000 rows' using errcode = '22023';
  end if;
  select low_stock_limit into v_limit from item_category_settings where company = p_company;
  v_low := cc_low_names(p_company);
  select max(synced_at) into v_cat_max from item_catalog where company = p_company;

  drop table if exists cr_up;
  create temp table cr_up on commit drop as
  with r as (
    select btrim(x->>'sku') as sku, btrim(x->>'code') as code
    from jsonb_array_elements(p_rows) x
    where coalesce(btrim(x->>'sku'), '') <> '' and coalesce(btrim(x->>'code'), '') <> ''
  ),
  stock as (
    select upper(btrim(sku)) as k, min(sku) as sku, sum(qty_on_hand) as qty from inventory where company = p_company group by 1
  ),
  cat as (
    select upper(btrim(sku)) as k, coalesce(max(nullif(nullif(btrim(tablet_cat), ''), '--')), '') as cat
    from item_catalog where company = p_company and synced_at >= v_cat_max - interval '2 hours' group by 1
  ),
  conf as (select upper(sku) as k from r group by 1 having count(distinct code) > 1),
  num as (
    select distinct on (code) code, name from item_category_numbers where company = p_company order by code, last_seen_at desc, name
  )
  select r.sku as typed, coalesce(s.sku, r.sku) as sku, r.code, num.name, coalesce(s.qty, 0) as qty, coalesce(c.cat, '') as cat,
         case when conf.k is not null then 'conflict'
              when num.code is null then 'unknown_number'
              when coalesce(s.qty, 0) <= 0 then 'not_in_stock'
              when coalesce(c.cat, '') <> '' and not (c.cat = any(v_low)) then 'has_category'
              when cc_is_exempt(p_company, coalesce(s.sku, r.sku), 'add') then 'exempt'
         end as reason
  from r
  left join stock s on s.k = upper(r.sku)
  left join cat c on c.k = upper(r.sku)
  left join conf on conf.k = upper(r.sku)
  left join num on num.code = r.code;

  select coalesce(jsonb_agg(jsonb_build_object('sku', typed, 'code', code, 'reason', reason) order by typed, code), '[]'::jsonb)
  into v_rejected from cr_up where reason is not null;

  drop table if exists cr_ok;
  create temp table cr_ok on commit drop as
    select distinct on (sku) sku, code, name, qty, cat from cr_up where reason is null order by sku;

  update item_category_answers a set retired_at = now(), retired_reason = 'replaced'
  from cr_ok o where a.company = p_company and a.sku = o.sku and a.retired_at is null;
  insert into item_category_answers (company, sku, code, name, answered_by)
  select p_company, sku, code, name, auth.uid() from cr_ok;

  update item_category_actions a set status = 'cancelled', updated_at = now(), last_error = 'cancelled: number uploaded'
  from cr_ok o where a.company = p_company and a.sku = o.sku and o.qty >= v_limit and a.status in ('pending', 'proposed');

  insert into item_category_actions (company, sku, action, from_category, to_category, to_code, source, reason, origin, status, decided_by, decided_at)
  select p_company, sku, 'RESTORE', nullif(cat, ''), name, code, 'answer', 'filled in the inquiry file', 'decision', 'pending', auth.uid(), now()
  from cr_ok where qty >= v_limit;

  select count(*) filter (where qty >= v_limit), count(*) filter (where qty < v_limit) into v_accepted, v_later from cr_ok;
  insert into item_category_log (company, event, by_user, detail)
  values (p_company, 'inquiry_uploaded', auth.uid(),
          jsonb_build_object('accepted', v_accepted, 'savedForLater', v_later, 'rejected', jsonb_array_length(v_rejected)));
  drop table if exists cr_up; drop table if exists cr_ok;

  return jsonb_build_object('accepted', v_accepted, 'savedForLater', v_later, 'rejected', v_rejected);
end;
$function$;
revoke all on function public.category_rules_upload(text, jsonb) from public, anon;
grant execute on function public.category_rules_upload(text, jsonb) to authenticated;
