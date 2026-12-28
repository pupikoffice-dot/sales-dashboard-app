-- Category rules, step 3: evaluation for a company with a settings row. Other companies keep the old code path.

create or replace function public.category_control_apply_rules(p_co text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
 set statement_timeout to '120s'
as $function$
declare
  v_set      item_category_settings;
  v_low      text[];
  v_snap     timestamptz;
  v_cat_max  timestamptz;
  v_n_stock  int;
  v_n_cat    int;
  v_thr      int;
  v_new_r    int;
  v_new_c    int;
  v_ins_r    int := 0;
  v_ins_p    int := 0;
  v_ins_c    int := 0;
  v_done     int := 0;
  v_cancel   int := 0;
  v_inq      int;
  v_batch    item_category_batches;
  v_status   text := 'ok';
  v_held     jsonb := null;
begin
  select * into v_set from item_category_settings where company = p_co;
  if not found then raise exception 'no category rules for %', p_co; end if;
  if not exists (select 1 from item_category_numbers where company = p_co and code = v_set.low_stock_code) then
    return jsonb_build_object('company', p_co, 'status', 'stale', 'reason', 'low-stock category number ' || v_set.low_stock_code || ' is unknown');
  end if;
  v_low := cc_low_names(p_co);
  select max(synced_at) into v_snap from inventory where company = p_co;
  select max(synced_at) into v_cat_max from item_catalog where company = p_co;

  drop table if exists cr_cat;
  drop table if exists cr_t;
  drop table if exists cr_want;
  create temp table cr_cat on commit drop as
    select c.sku, coalesce(max(nullif(nullif(btrim(c.tablet_cat), ''), '--')), '') as cat
    from item_catalog c where c.company = p_co and c.synced_at >= v_cat_max - interval '2 hours'
    group by c.sku;
  create index on cr_cat (sku);
  select count(*) filter (where cat <> '') into v_n_cat from cr_cat;
  select count(distinct sku) into v_n_stock from inventory where company = p_co and btrim(sku) <> 'סך הכל';

  -- an uploaded answer is used up once the ERP shows a real category (or exactly the answer)
  update item_category_answers a set retired_at = now(), retired_reason = 'category set'
  from cr_cat c
  where a.company = p_co and a.retired_at is null and c.sku = a.sku and c.cat <> ''
    and (not (c.cat = any(v_low)) or c.cat = a.name);

  create temp table cr_t on commit drop as select * from cc_targets(p_co);
  create temp table cr_want on commit drop as
    select t.sku,
           case when t.bucket = 'remove' then 'CLEAR' else 'RESTORE' end as action,
           case when t.bucket = 'remove' then '' else t.target_name end as to_category,
           case when t.bucket = 'update' then null else t.cur_category end as from_category,
           t.target_code as to_code,
           t.source,
           case when t.bucket = 'proposal' then 'proposed' else 'pending' end as status
    from cr_t t
    where t.bucket = 'remove' or (t.bucket in ('update', 'proposal') and t.target_name is not null);
  create index on cr_want (sku);

  -- already in the ERP
  update item_category_actions a set status = 'done', updated_at = now(), last_error = null
  where a.company = p_co and a.status in ('pending', 'proposed')
    and coalesce((select c.cat from cr_cat c where c.sku = a.sku), '') = case when a.action = 'CLEAR' then '' else a.to_category end;
  get diagnostics v_done = row_count;

  -- no longer what the rules want
  with x as (
    update item_category_actions a set status = 'cancelled', updated_at = now(), last_error = 'cancelled: no longer matches the rules'
    where a.company = p_co and a.status in ('pending', 'proposed')
      and not exists (
        select 1 from cr_want w
        where w.sku = a.sku and w.action = a.action
          and case
                when a.action = 'CLEAR' then w.from_category is not distinct from a.from_category
                else w.to_category = a.to_category
                     and case when w.status = 'pending' then a.status = 'pending'
                              else a.status = 'proposed' or (a.status = 'pending' and a.origin = 'decision') end
              end)
    returning a.sku, a.id
  )
  insert into item_category_log (company, sku, event, detail)
  select p_co, sku, 'action_cancelled', jsonb_build_object('action_id', id, 'why', 'no longer matches the rules') from x;
  get diagnostics v_cancel = row_count;

  update item_category_actions a set to_code = w.to_code, source = coalesce(a.source, w.source)
  from cr_want w
  where a.company = p_co and a.status in ('pending', 'proposed') and w.sku = a.sku and w.action = a.action
    and (a.to_code is distinct from w.to_code or a.source is null);

  -- a "no" lasts only while the same suggestion would still be made
  update item_category_actions a set status = 'cancelled', updated_at = now(), last_error = 'rejection no longer applies'
  where a.company = p_co and a.status = 'rejected'
    and not exists (select 1 from cr_want w where w.sku = a.sku and w.status = 'proposed' and w.to_category = a.to_category);

  delete from cr_want w
  where exists (select 1 from item_category_actions a where a.company = p_co and a.sku = w.sku and a.status in ('pending', 'proposed'))
     or (w.status = 'proposed' and exists (select 1 from item_category_actions a
           where a.company = p_co and a.sku = w.sku and a.status = 'rejected' and a.to_category = w.to_category))
     or exists (select 1 from item_category_actions a
           where a.company = p_co and a.sku = w.sku and a.action = w.action and a.to_category = w.to_category
             and a.status in ('done', 'failed') and a.updated_at > now() - interval '1 day');

  -- safety limit
  select count(*) filter (where action = 'RESTORE'), count(*) filter (where action = 'CLEAR') into v_new_r, v_new_c from cr_want;
  v_thr := greatest(least(floor(v_n_cat * 0.05)::int, 300), 0);
  select * into v_batch from item_category_batches where company = p_co and status in ('held', 'approved');
  if found and v_batch.status = 'approved' then
    update item_category_batches set status = 'released', released_at = now() where id = v_batch.id;
    insert into item_category_log (company, event, detail)
      values (p_co, 'batch_released', jsonb_build_object('batch', v_batch.id, 'restores', v_new_r, 'removals', v_new_c));
  elsif v_new_r + v_new_c > v_thr then
    if found then
      update item_category_batches set new_flags = 0, new_restores = v_new_r, new_removals = v_new_c, threshold = v_thr, catalog_items = v_n_cat
      where id = v_batch.id returning * into v_batch;
    else
      insert into item_category_batches (company, new_flags, new_restores, new_removals, threshold, catalog_items)
      values (p_co, 0, v_new_r, v_new_c, v_thr, v_n_cat) returning * into v_batch;
      insert into item_category_log (company, event, detail)
        values (p_co, 'batch_held', jsonb_build_object('batch', v_batch.id, 'restores', v_new_r, 'removals', v_new_c, 'threshold', v_thr));
    end if;
    v_status := 'held';
    v_held := jsonb_build_object('id', v_batch.id, 'newFlags', 0, 'newRestores', v_new_r, 'newRemovals', v_new_c,
                                 'threshold', v_thr, 'catalogItems', v_n_cat, 'mailedAt', v_batch.mailed_at);
  elsif found then
    update item_category_batches set status = 'dismissed' where id = v_batch.id;
  end if;

  if v_status <> 'held' then
    with x as (
      insert into item_category_actions (company, sku, action, from_category, to_category, to_code, source, reason, origin, status, batch_id)
      select p_co, sku, action, from_category, to_category, to_code, source,
             case source when 'no_stock' then 'no stock' when 'low_stock' then 'stock below ' || v_set.low_stock_limit
                         when 'answer' then 'filled in the inquiry file' else 'earlier category' end,
             'auto', status, v_batch.id
      from cr_want
      on conflict do nothing
      returning action, status
    )
    select count(*) filter (where action = 'RESTORE' and status = 'pending'), count(*) filter (where status = 'proposed'),
           count(*) filter (where action = 'CLEAR') into v_ins_r, v_ins_p, v_ins_c from x;
    if v_ins_r + v_ins_p + v_ins_c > 0 then
      insert into item_category_log (company, event, detail)
        values (p_co, 'queued', jsonb_build_object('restores', v_ins_r, 'proposals', v_ins_p, 'removals', v_ins_c));
    end if;
  end if;

  -- these companies have no per-item "to decide" step
  update item_category_flags set resolved_at = now(), resolved_reason = 'rules' where company = p_co and resolved_at is null;

  select count(*) into v_inq from cr_t where bucket = 'inquiry';

  insert into item_category_runs as r (company, stock_snapshot, stock_items, catalog_items, evaluated_at, last_status, last_result)
  values (p_co, v_snap, v_n_stock, v_n_cat, now(), v_status, null)
  on conflict (company) do update set stock_snapshot = excluded.stock_snapshot, stock_items = excluded.stock_items,
    catalog_items = excluded.catalog_items, evaluated_at = excluded.evaluated_at, last_status = excluded.last_status;

  drop table if exists cr_cat; drop table if exists cr_t; drop table if exists cr_want;

  return jsonb_build_object('company', p_co, 'status', v_status, 'mode', 'rules',
    'newRestores', v_ins_r, 'proposals', v_ins_p, 'newRemovals', v_ins_c, 'inquiry', v_inq,
    'done', v_done, 'cancelled', v_cancel, 'capThreshold', v_thr, 'held', v_held);
end;
$function$;
revoke all on function public.category_control_apply_rules(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- patches to the live functions
-- Anchors are single code lines: stored bodies may hold CRLF, and some databases hold them without comments.
do $$
declare
  d text;
  patches constant text[] := array[
    -- function, anchor, replacement
    ['public.category_control_eval_company(text)',
     'update item_category_flags f set resolved_at = now(),',
     'if exists (select 1 from item_category_settings where company = p_co) then drop table if exists cc_stock; drop table if exists cc_cat; return category_control_apply_rules(p_co); end if; update item_category_flags f set resolved_at = now(),'],
    ['public.category_control_evaluate(text, boolean)',
     '''newRestores'', new_restores,',
     '''newRestores'', new_restores, ''newRemovals'', new_removals,'],
    ['public.get_category_control(text)',
     '''newRestores'', b.new_restores,',
     '''newRestores'', b.new_restores, ''newRemovals'', b.new_removals,'],
    ['public.get_category_control(text)',
     'a.status <> ''pending''',
     'a.status not in (''pending'', ''proposed'')'],
    ['public.category_control_undo(text, text, text, bigint)',
     'elsif p_what = ''action'' then',
     'elsif p_what = ''action'' and exists (select 1 from item_category_settings where company = p_company) then return jsonb_build_object(''done'', 0); elsif p_what = ''action'' then']
  ];
  i int;
begin
  for i in 1 .. array_length(patches, 1) loop
    d := pg_get_functiondef(patches[i][1]::regprocedure);
    if (length(d) - length(replace(d, patches[i][2], ''))) / length(patches[i][2]) <> 1 then
      raise exception '%: pattern not found exactly once: %', patches[i][1], patches[i][2];
    end if;
    execute replace(d, patches[i][2], patches[i][3]);
  end loop;
end $$;
