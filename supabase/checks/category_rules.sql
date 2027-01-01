-- Category rules. Run on BETA only, one section at a time (each is its own begin..rollback). No error = pass.
-- Test company is 'gold' (the company column only allows the four real codes); its rows are cleared inside
-- the transaction and restored by the rollback.

-- ================================================================ section: tables
begin;
delete from public.item_catalog where company = 'gold';
insert into public.item_category_codes (company, level, code, description) values ('gold',7,'91','ZZT-BLOCKED'), ('gold',7,'5','ZZT-TOYS'), ('gold',7,'8','ZZT-NEW');
delete from public.item_category_codes where company='gold' and code='5';
do $$ begin
  assert exists (select 1 from public.item_category_numbers where company='gold' and code='5' and name='ZZT-TOYS'), 'number list must keep vanished categories';
end $$;
insert into public.item_catalog (company, sku, tablet_cat, synced_at) values ('gold','ZZT-1','ZZT-TOYS', now() - interval '1 hour');
update public.item_catalog set tablet_cat_code='5' where company='gold' and sku='ZZT-1';
do $$ begin
  assert (select keep_category='ZZT-TOYS' and keep_code='5' from public.item_category_last where company='gold' and sku='ZZT-1'), 'number captured';
end $$;
update public.item_catalog set tablet_cat='ZZT-BLOCKED', synced_at=now() where company='gold' and sku='ZZT-1';
update public.item_catalog set tablet_cat_code='91' where company='gold' and sku='ZZT-1';
do $$ begin
  assert (select keep_category='ZZT-TOYS' and keep_code='5' and last_category='ZZT-BLOCKED' and previous_category='ZZT-TOYS'
          from public.item_category_last where company='gold' and sku='ZZT-1'), 'keep survives a period at 91';
end $$;
update public.item_catalog set tablet_cat='ZZT-NEW', synced_at=now() where company='gold' and sku='ZZT-1';
do $$ begin
  assert (select keep_category='ZZT-NEW' and keep_code is null from public.item_category_last where company='gold' and sku='ZZT-1'), 'a new name drops the old number';
end $$;
insert into public.item_category_actions (company, sku, action, to_category, status, source) values ('gold','ZZT-1','RESTORE','x','proposed','history');
insert into public.item_category_actions (company, sku, action, to_category, status, source) values ('gold','ZZT-1','RESTORE','y','pending','history') on conflict do nothing;
do $$ begin
  assert (select count(*)=1 from public.item_category_actions where company='gold' and sku='ZZT-1'), 'one open row per item';
end $$;
do $$ declare t text; begin
  set local role authenticated;
  foreach t in array array['item_category_settings','item_category_exemptions','item_category_numbers','item_category_answers'] loop
    begin
      execute format('select 1 from public.%I limit 1', t);
      raise assert_failure using message = t || ' is readable by users';
    exception when insufficient_privilege then null;
    end;
  end loop;
  reset role;
end $$;
rollback;

-- ================================================================ section: targets
begin;
delete from public.inventory where company = 'gold';
delete from public.item_catalog where company = 'gold';
insert into public.item_category_settings (company, low_stock_limit, low_stock_code, never_remove) values ('gold', 20, '91', '{ZZT-SERVICE}');
insert into public.item_category_codes (company, level, code, description) values
  ('gold',7,'91','ZZT-BLOCKED'), ('gold',7,'5','ZZT-TOYS'), ('gold',7,'6','ZZT-DUP'), ('gold',7,'7','ZZT-DUP'), ('gold',7,'9','ZZT-SERVICE');
insert into public.item_catalog (company, sku, tablet_cat, synced_at) select 'gold', v.sku, v.cat, now() from (values
  ('ZZT-A',''), ('ZZT-B',''), ('ZZT-C','--'), ('ZZT-D',''), ('ZZT-E',''), ('ZZT-F',''), ('ZZT-H','ZZT-BLOCKED'), ('ZZT-I','ZZT-BLOCKED'),
  ('ZZT-J',''), ('ZZT-K','ZZT-TOYS'), ('ZZT-L','ZZT-TOYS'), ('ZZT-M','ZZT-SERVICE'), ('ZZT-N','ZZT-TOYS'), ('DFZ-ZZT-O',''), ('DFZ','ZZT-TOYS'),
  ('ZZT-P','ZZT-TOYS'), ('ZZT-Q','ZZT-BLOCKED'), ('ZZT-R','')) v(sku, cat);
insert into public.inventory (company, sku, name, qty_on_hand, synced_at) select 'gold', v.sku, v.sku || ' name', v.qty, now() from (values
  ('ZZT-A',19), ('ZZT-B',20), ('ZZT-C',20), ('ZZT-D',50), ('ZZT-E',50), ('ZZT-F',3), ('ZZT-G',30), ('ZZT-H',30), ('ZZT-I',19), ('ZZT-J',30),
  ('ZZT-K',0), ('ZZT-M',-2), ('ZZT-N',0), ('DFZ-ZZT-O',5), ('DFZ',0), ('ZZT-P',0), ('ZZT-Q',30), ('ZZT-R',30)) v(sku, qty);
-- history of the items that have no category today
insert into public.item_category_last (company, sku, last_category, category_seen_at, first_seen_with_this_category, keep_category)
select 'gold', v.sku, v.keep, now(), now(), v.keep from (values
  ('ZZT-A','ZZT-TOYS'), ('ZZT-B','ZZT-TOYS'), ('ZZT-D','ZZT-DUP'), ('ZZT-E','ZZT-GONE'), ('ZZT-G','ZZT-TOYS'), ('ZZT-J','ZZT-DUP'), ('ZZT-R','ZZT-TOYS')) v(sku, keep);
update public.item_category_last set keep_category = 'ZZT-TOYS' where company = 'gold' and sku in ('ZZT-H','ZZT-I');
insert into public.item_category_answers (company, sku, code, name) values ('gold','ZZT-J','5','ZZT-TOYS');
insert into public.item_category_marks (company, sku, kind) values ('gold','ZZT-N','presale'), ('gold','ZZT-R','exempt');
insert into public.item_category_exemptions (company, report, match, value) values ('gold','both','prefix','dfz'), ('gold','add','item','zzt-p');
do $$
declare bad text;
begin
  with got as (
    select sku, bucket || '|' || coalesce(source,'') || '|' || coalesce(target_code,'') r from public.cc_targets('gold')
  ), want(sku, r) as (values
    ('ZZT-A','update|low_stock|91'), ('ZZT-B','update|history|5'), ('ZZT-C','inquiry||'), ('ZZT-D','inquiry||'), ('ZZT-E','inquiry||'),
    ('ZZT-F','update|low_stock|91'), ('ZZT-G','update|history|5'), ('ZZT-H','proposal|history|5'), ('ZZT-J','update|answer|5'),
    ('ZZT-K','remove|no_stock|'), ('ZZT-L','remove|no_stock|'), ('ZZT-P','remove|no_stock|'), ('ZZT-Q','inquiry||')
  )
  select string_agg(side || ' ' || sku || ' ' || r, '; ') into bad from (
    select 'unexpected' side, * from (select * from got except all select * from want) a
    union all select 'missing', * from (select * from want except all select * from got) b) d;
  assert bad is null, bad;
  assert (select old_category = 'ZZT-DUP' from public.cc_targets('gold') where sku = 'ZZT-D'), 'inquiry carries the old name';
  assert (select target_name = 'ZZT-BLOCKED' from public.cc_targets('gold') where sku = 'ZZT-A'), 'low stock carries the 91 name';
  assert (select name = 'ZZT-A name' and qty = 19 from public.cc_targets('gold') where sku = 'ZZT-A'), 'name and stock';
  assert not exists (select 1 from public.cc_targets('pupik')), 'no settings, no rows';
  set local role authenticated;
  begin
    perform 1 from public.cc_targets('gold');
    raise assert_failure using message = 'users can call cc_targets';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
rollback;

-- ================================================================ section: evaluate
begin;
delete from public.inventory where company = 'gold';
delete from public.item_catalog where company = 'gold';
insert into public.item_category_settings (company, low_stock_limit, low_stock_code) values ('gold', 20, '91');
insert into public.item_category_codes (company, level, code, description) values ('gold',7,'91','ZZT-BLOCKED'), ('gold',7,'5','ZZT-TOYS');
create temp table v (sku text, cat text, qty numeric) on commit drop;
insert into v values ('ZZT-A','',19), ('ZZT-B','',30), ('ZZT-H','ZZT-BLOCKED',30), ('ZZT-H2','ZZT-BLOCKED',30), ('ZZT-K','ZZT-TOYS',0),
  ('ZZT-L','ZZT-TOYS',0), ('ZZT-M','',30), ('ZZT-Q','ZZT-BLOCKED',30);
insert into v select 'ZZT-Z-' || g, 'ZZT-TOYS', 100 from generate_series(1, 400) g;   -- filler: safety limit = 20
insert into public.item_catalog (company, sku, tablet_cat, synced_at) select 'gold', sku, cat, now() from v;
insert into public.inventory (company, sku, qty_on_hand, synced_at) select 'gold', sku, qty, now() from v;
insert into public.item_category_last (company, sku, last_category, category_seen_at, first_seen_with_this_category, keep_category)
select 'gold', sku, 'ZZT-TOYS', now(), now(), 'ZZT-TOYS' from v where sku in ('ZZT-A','ZZT-B','ZZT-M');
update public.item_category_last set keep_category = 'ZZT-TOYS' where company = 'gold' and sku in ('ZZT-H','ZZT-H2','ZZT-Q');
insert into public.item_category_actions (company, sku, action, to_category, origin) values ('gold','ZZT-B','RESTORE','ZZT-TOYS','auto');
insert into public.item_category_flags (company, sku) values ('gold','ZZT-K');

do $$
declare r jsonb; n int;
begin
  -- first run
  r := public.category_control_apply_rules('gold');
  assert r->>'status' = 'ok' and r->>'mode' = 'rules', r::text;
  assert (r->>'newRestores')::int = 2 and (r->>'proposals')::int = 3 and (r->>'newRemovals')::int = 2, r::text;
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-H' and status='proposed' and to_code='5' and from_category='ZZT-BLOCKED'), 'proposal';
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-K' and action='CLEAR' and status='pending' and source='no_stock' and from_category='ZZT-TOYS'), 'removal';
  assert (select count(*)=1 and bool_and(to_code='5' and source='history') from item_category_actions where company='gold' and sku='ZZT-B'), 'existing suggestion is completed, not duplicated';
  assert exists (select 1 from item_category_flags where company='gold' and sku='ZZT-K' and resolved_reason='rules'), 'flags closed';

  -- second run: nothing new
  r := public.category_control_apply_rules('gold');
  assert (r->>'newRestores')::int = 0 and (r->>'proposals')::int = 0 and (r->>'newRemovals')::int = 0 and (r->>'cancelled')::int = 0, r::text;

  -- things change
  update inventory set qty_on_hand = 19 where company='gold' and sku='ZZT-B';
  update item_catalog set tablet_cat = 'ZZT-BLOCKED', synced_at = now() where company='gold' and sku in ('ZZT-A','ZZT-M');
  update inventory set qty_on_hand = 50 where company='gold' and sku='ZZT-K';
  update item_category_actions set status = 'rejected' where company='gold' and sku='ZZT-H2';
  update item_catalog set tablet_cat = '', synced_at = now() where company='gold' and sku='ZZT-Q';
  r := public.category_control_apply_rules('gold');
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-B' and status='cancelled' and to_category='ZZT-TOYS'), 'B old cancelled';
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-B' and status='pending' and to_category='ZZT-BLOCKED' and to_code='91'), 'B retargeted to 91';
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-A' and status='done' and to_category='ZZT-BLOCKED'), 'A entered in the ERP';
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-K' and status='cancelled' and action='CLEAR'), 'K got stock';
  assert (select count(*)=1 and bool_and(status='rejected') from item_category_actions where company='gold' and sku='ZZT-H2'), 'rejected stays rejected';
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-Q' and status='pending' and to_category='ZZT-TOYS'), 'emptied: proposal became an update';
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-Q' and status='cancelled'), 'emptied: proposal cancelled';
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-M' and status='cancelled'), 'M automatic row cancelled';
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-M' and status='proposed' and to_category='ZZT-TOYS'), 'M now needs approval';

  -- a rejection never hides a plain update; an approval survives; 91 done today does not block the next proposal
  update item_catalog set tablet_cat = '', synced_at = now() where company='gold' and sku='ZZT-H2';
  update item_category_actions set status='pending', origin='decision' where company='gold' and sku='ZZT-H' and status='proposed';
  update item_catalog set tablet_cat = 'ZZT-BLOCKED', synced_at = now() where company='gold' and sku='ZZT-B';
  r := public.category_control_apply_rules('gold');
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-H2' and status='pending' and to_category='ZZT-TOYS'), 'update after rejection';
  assert not exists (select 1 from item_category_actions where company='gold' and sku='ZZT-H2' and status='rejected'), 'old rejection released';
  assert (select count(*)=1 and bool_and(status='pending' and origin='decision') from item_category_actions where company='gold' and sku='ZZT-H'), 'approval survives';
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-B' and status='done' and to_category='ZZT-BLOCKED'), 'B done';
  update inventory set qty_on_hand = 30 where company='gold' and sku='ZZT-B';
  r := public.category_control_apply_rules('gold');
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-B' and status='proposed' and to_category='ZZT-TOYS'), 'proposal the same day';

  -- safety limit (fewer than 20 categorised items: limit 0)
  delete from item_catalog where company='gold' and sku like 'ZZT-Z-%';
  delete from inventory where company='gold' and sku like 'ZZT-Z-%';
  insert into item_catalog (company, sku, tablet_cat, synced_at) values ('gold','ZZT-N1','ZZT-TOYS', now());
  r := public.category_control_apply_rules('gold');
  assert r->>'status' = 'held', r::text;
  assert not exists (select 1 from item_category_actions where company='gold' and sku='ZZT-N1'), 'held: nothing queued';
  assert exists (select 1 from item_category_batches where company='gold' and status='held' and new_removals = 1), 'batch counts removals';
  insert into inventory (company, sku, qty_on_hand, synced_at) values ('gold','ZZT-N1', 50, now());
  r := public.category_control_apply_rules('gold');
  assert r->>'status' = 'ok', r::text;
  assert not exists (select 1 from item_category_batches where company='gold' and status in ('held','approved')), 'batch dismissed when back under the limit';
  update inventory set qty_on_hand = 0 where company='gold' and sku='ZZT-N1';
  r := public.category_control_apply_rules('gold');
  assert r->>'status' = 'held', r::text;
  update item_category_batches set status='approved' where company='gold' and status='held';
  r := public.category_control_apply_rules('gold');
  assert exists (select 1 from item_category_actions where company='gold' and sku='ZZT-N1' and status='pending'), 'approved batch is queued';
  assert exists (select 1 from item_category_batches where company='gold' and status='released'), 'batch released';

  -- unknown low-stock number changes nothing
  select count(*) into n from item_category_actions where company='gold';
  update item_category_settings set low_stock_code='99' where company='gold';
  r := public.category_control_apply_rules('gold');
  assert r->>'status' = 'stale', r::text;
  update item_category_settings set low_stock_code='91' where company='gold';
  -- stale files: the guard runs before the rules
  r := public.category_control_eval_company('gold');
  assert r->>'status' = 'stale', r::text;
  assert (select count(*) from item_category_actions where company='gold') = n, 'nothing changed';
  -- no undo for rules companies
  assert position('item_category_settings' in (select prosrc from pg_proc where proname='category_control_undo' and pronamespace='public'::regnamespace)) > 0, 'undo guard';
  assert position('''proposed''' in (select prosrc from pg_proc where proname='get_category_control' and pronamespace='public'::regnamespace)) > 0, 'history hides proposals';
end $$;
rollback;

-- ================================================================ section: evaluate-mt (the real patched path)
begin;
insert into public.item_category_exemptions (company, report, match, value)
select 'mt', 'both', 'prefix', p from unnest(array['DFZ','PRM','ALN','ASD','BBG','FFG','BAN','IRNS','MFT','SMBD']) p;
insert into public.item_category_settings (company, never_remove) values ('mt', '{שירות}');
do $$
declare r jsonb;
begin
  r := public.category_control_evaluate('mt') -> 'companies' -> 0;
  assert r->>'mode' = 'rules', r::text;
  if r->>'status' = 'held' then   -- a first run is over the safety limit; approve it so the insert path runs
    update item_category_batches set status = 'approved' where company='mt' and status='held';
    r := public.category_control_evaluate('mt') -> 'companies' -> 0;
  end if;
  assert r->>'status' = 'ok', r::text;
  assert not exists (select 1 from item_category_flags where company='mt' and resolved_at is null), 'no open flags';
  assert not exists (select 1 from cc_targets('mt') where sku='SPR-0963' and bucket='remove'), 'service item is kept';
  assert not exists (select 1 from item_category_actions where company='mt' and sku='SPR-0963' and action='CLEAR' and status='pending'), 'service item not queued';
  assert not exists (select 1 from cc_targets('mt') where bucket in ('update','proposal') and target_name is null), 'every target number has a name';
end $$;
rollback;

-- ================================================================ section: rpcs
begin;
create temp table t_ids on commit drop as
  select case when role::text in ('admin','super_admin') then 'admin' else 'plain' end as kind, min(id::text) as id
  from public.user_profiles p
  where role::text in ('admin','super_admin')
     or not exists (select 1 from public.category_control_writers w where w.user_id = p.id)
  group by 1;
grant select on t_ids to authenticated;
insert into public.item_category_settings (company, never_remove) values ('mt', '{שירות}') on conflict (company) do nothing;
insert into public.item_category_numbers (company, code, name) values ('mt','9901','ZZT-TOYS'), ('mt','9902','ZZT-GAMES');
create temp table v (sku text, cat text, qty numeric) on commit drop;
insert into v values ('ZZT-G','',30), ('ZZT-S','',5), ('ZZT-O','',0), ('ZZT-C','ZZT-TOYS',30), ('ZZT-X','',30), ('ZZT-U','',30),
  ('ZZT-E','',30), ('ZZT-B','',30), ('ZZT-L','ZZT-TOYS',0), ('ZZT-P','',30);
insert into v select 'ZZT-M-' || g, '', 40 from generate_series(1, 50) g;
insert into public.item_catalog (company, sku, tablet_cat, synced_at)
  select 'mt', sku, cat, (select max(synced_at) from public.item_catalog where company='mt') from v;
insert into public.inventory (company, sku, name, qty_on_hand, synced_at)
  select 'mt', sku, sku || ' name', qty, (select max(synced_at) from public.inventory where company='mt') from v;
insert into public.item_category_exemptions (company, report, match, value) values ('mt','add','item','zzt-e');
insert into public.item_category_actions (company, sku, action, from_category, to_category) values ('mt','ZZT-L','CLEAR','ZZT-TOYS','');
insert into public.item_category_actions (company, sku, action, from_category, to_category, status, source)
  values ('mt','ZZT-P','RESTORE',null,'ZZT-GAMES','proposed','history');

-- plain user: reads nothing, changes nothing
do $$
declare r jsonb;
begin
  assert (select count(*) = 2 from t_ids), 'need one admin and one plain user';
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from t_ids where kind='plain'), 'role','authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.category_rules_upload('mt', '[]'::jsonb);
    raise assert_failure using message = 'plain user could upload';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.category_rules_add_keep('mt','remove','item','ZZT-L');
    raise assert_failure using message = 'plain user could add an exemption';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.category_rules_add_keep('mt','presale','item','ZZT-L');
    raise assert_failure using message = 'plain user could mark pre-sale';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.category_rules_decide('mt', array[1]::bigint[], 'approve');
    raise assert_failure using message = 'plain user could decide';
  exception when insufficient_privilege then null;
  end;
  r := public.get_category_rules();
  assert r->>'canApprove' = 'false' and r->>'canWrite' = 'false', r::text;
  -- the lists are for the company's admins only
  assert r->'update' = '[]'::jsonb and r->'proposals' = '[]'::jsonb and r->'removals' = '[]'::jsonb
     and r->'inquiry' = '[]'::jsonb and r->'numbers' = '[]'::jsonb and r->'keeps' = '[]'::jsonb, 'plain user sees lists';
  reset role;
  set local role anon;
  begin
    perform public.get_category_rules();
    raise assert_failure using message = 'anon could read';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

-- admin
do $$
declare r jsonb; reasons text; n int; rows jsonb; v_id bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from t_ids where kind='admin'), 'role','authenticated')::text, true);

  set local role authenticated;
  r := public.category_rules_upload('mt', '[{"sku":"ZZT-U","code":"nope"},{"sku":"ZZT-O","code":"9901"},{"sku":"ZZT-C","code":"9901"},
    {"sku":"ZZT-X","code":"9901"},{"sku":"zzt-x","code":"9902"},{"sku":" zzt-g ","code":" 9901 "},{"sku":"ZZT-S","code":"9901"},
    {"sku":"ZZT-B","code":""},{"sku":"ZZT-E","code":"9901"}]'::jsonb);
  reset role;
  assert (r->>'accepted')::int = 1 and (r->>'savedForLater')::int = 1, r::text;
  select string_agg((x->>'sku') || ':' || (x->>'reason'), ',' order by x->>'sku', x->>'reason') into reasons from jsonb_array_elements(r->'rejected') x;
  assert lower(reasons) = 'zzt-c:has_category,zzt-e:exempt,zzt-o:not_in_stock,zzt-u:unknown_number,zzt-x:conflict,zzt-x:conflict', reasons;
  assert exists (select 1 from item_category_actions where company='mt' and sku='ZZT-G' and status='pending' and origin='decision'
                 and source='answer' and to_category='ZZT-TOYS' and to_code='9901'), 'accepted row queued';
  assert exists (select 1 from item_category_answers where company='mt' and sku='ZZT-S' and retired_at is null), 'answer saved for later';
  assert not exists (select 1 from item_category_actions where company='mt' and sku='ZZT-S'), 'nothing queued under the limit';

  select jsonb_agg(jsonb_build_object('sku', sku, 'code', '9902')) into rows from v where sku like 'ZZT-M-%';
  set local role authenticated;
  r := public.category_rules_upload('mt', rows);
  reset role;
  assert (r->>'accepted')::int = 50, 'uploads are outside the safety limit: ' || r::text;

  select id into v_id from item_category_actions where company='mt' and sku='ZZT-P' and status='proposed';
  set local role authenticated;
  r := public.category_rules_decide('mt', array[v_id, -1]::bigint[], 'approve');
  reset role;
  assert (r->>'done')::int = 1 and (r->>'skipped')::int = 1, r::text;
  assert exists (select 1 from item_category_actions where id=v_id and status='pending' and origin='decision' and decided_by is not null), 'approved';

  select count(*) into n from item_category_actions where company='mt';
  set local role authenticated;
  r := public.category_rules_add_keep('mt','remove','item','zzt-l','stays');
  begin
    perform public.category_rules_add_keep('mt','presale','item','ZZT-G');
    raise assert_failure using message = 'pre-sale on an item with stock';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.category_rules_add_keep('mt','presale','prefix','ZZT');
    raise assert_failure using message = 'pre-sale by prefix';
  exception when invalid_parameter_value then null;
  end;
  perform public.category_rules_add_keep('mt','presale','item','zzt-o');
  r := public.get_category_rules();
  reset role;
  assert exists (select 1 from item_category_actions where company='mt' and sku='ZZT-L' and status='cancelled'), 'removal cancelled';
  assert (select count(*) from item_category_actions where company='mt') = n, 'keep queues nothing';
  assert r->'rulesCompanies' = '["mt"]'::jsonb and r->>'canApprove' = 'true', r->>'rulesCompanies';
  assert exists (select 1 from jsonb_array_elements(r->'update') x where x->>'sku'='ZZT-G' and x->>'code'='9901' and x->>'category'='ZZT-TOYS' and x->>'name'='ZZT-G name' and (x->>'wms')::numeric=30), 'update row';
  assert exists (select 1 from jsonb_array_elements(r->'numbers') x where x->>'code'='9901' and x->>'name'='ZZT-TOYS'), 'numbers';
  assert exists (select 1 from jsonb_array_elements(r->'keeps') x where x->>'table'='exemption' and x->>'kind'='remove' and x->>'value'='zzt-l' and x->>'note'='stays'), 'exemption listed';
  assert exists (select 1 from jsonb_array_elements(r->'keeps') x where x->>'table'='mark' and x->>'kind'='presale' and x->>'value'='ZZT-O'), 'pre-sale listed with the real item number';
  assert not exists (select 1 from jsonb_array_elements(r->'inquiry') x where x->>'sku' in ('ZZT-G','ZZT-S')), 'answered items leave the inquiry';
  assert exists (select 1 from jsonb_array_elements(r->'inquiry') x where x->>'sku'='ZZT-U'), 'unanswered item is in the inquiry';

  select (x->>'id')::bigint into v_id from jsonb_array_elements(r->'keeps') x where x->>'value'='zzt-l';
  set local role authenticated;
  r := public.category_rules_remove_keep('mt','exemption', v_id);
  reset role;
  assert (r->>'done')::int = 1, r::text;
  assert exists (select 1 from item_category_exemptions where id=v_id and removed_at is not null and removed_by is not null), 'soft removed';
  select id into v_id from item_category_marks where company='mt' and sku='ZZT-O' and cleared_at is null;
  set local role authenticated;
  r := public.category_rules_remove_keep('mt','mark', v_id);
  reset role;
  assert (r->>'done')::int = 1, r::text;
end $$;
rollback;

-- ================================================================ section: email
begin;
delete from public.inventory where company = 'gold';
delete from public.item_catalog where company = 'gold';
insert into public.item_category_settings (company) values ('gold');
insert into public.item_category_numbers (company, code, name, last_seen_at) values
  ('gold','5','ZZT-OLDNAME', now() - interval '1 day'), ('gold','5','ZZT-TOYS', now());
insert into public.item_catalog (company, sku, tablet_cat, synced_at) values ('gold','ZZT-Q','',now()), ('gold','ZZT-S','ZZT-TOYS',now());
insert into public.inventory (company, sku, name, qty_on_hand, synced_at) values ('gold','ZZT-Q','ZZT-Q name',30,now()), ('gold','ZZT-S','ZZT-S name',30,now());
do $$
declare r jsonb := public.data_health_category_inquiry();
begin
  assert r->'companies' ? 'gold', r->>'companies';
  assert (select count(*) from jsonb_array_elements(r->'rows') x where x->>'company'='gold') = 1, r->>'rows';
  assert exists (select 1 from jsonb_array_elements(r->'rows') x where x->>'sku'='ZZT-Q' and x->>'name'='ZZT-Q name' and (x->>'qty')::numeric=30), r->>'rows';
  assert (select jsonb_agg(x->>'name') from jsonb_array_elements(r->'numbers') x where x->>'company'='gold' and x->>'code'='5') = '["ZZT-TOYS"]'::jsonb, 'one name per number, the latest';
  assert not has_function_privilege('authenticated', 'public.data_health_category_inquiry()', 'execute'), 'service role only';
  assert not has_function_privilege('anon', 'public.data_health_category_inquiry()', 'execute'), 'service role only';
  assert has_function_privilege('service_role', 'public.data_health_category_inquiry()', 'execute'), 'service role runs it';
end $$;
rollback;

-- ================================================================ section: review (findings of the branch review)
begin;
create temp table t_ids on commit drop as
  select min(id::text) as id from public.user_profiles where role::text in ('admin','super_admin');
grant select on t_ids to authenticated;
delete from public.inventory where company = 'gold';
delete from public.item_catalog where company = 'gold';
delete from public.item_category_numbers where company = 'gold';
delete from public.item_category_codes where company = 'gold';
insert into public.item_category_settings (company, low_stock_limit, low_stock_code) values ('gold', 20, '91');
insert into public.item_category_settings (company) values ('mt') on conflict (company) do nothing;
insert into public.item_category_codes (company, level, code, description) values ('gold',7,'91','ZZT-BLOCKED'), ('gold',7,'5','ZZT-TOYS');

-- 1) an exemption prefix typed with a hyphen
do $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from t_ids), 'role','authenticated')::text, true);
  set local role authenticated;
  perform public.category_rules_add_keep('mt','add','prefix',' zzt- ');
  begin
    perform public.category_rules_add_keep('mt','add','prefix','ZZT-7');
    raise assert_failure using message = 'prefix with a hyphen inside was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.category_rules_add_keep('mt','add','prefix','-');
    raise assert_failure using message = 'empty prefix was accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  assert public.cc_is_exempt('mt','ZZT-1','add'), 'ZZT- exempts ZZT-1';
  assert exists (select 1 from public.item_category_exemptions where company='mt' and value='zzt' and removed_at is null), 'stored without the hyphen';
end $$;

-- 2) answering the low-stock number never returns to the inquiry
insert into public.item_catalog (company, sku, tablet_cat, synced_at) values
  ('gold','ZZT-ON91','ZZT-BLOCKED',now()), ('gold','ZZT-NONE','',now());
insert into public.item_catalog (company, sku, tablet_cat, synced_at) select 'gold', 'ZZT-Z-' || g, 'ZZT-TOYS', now() from generate_series(1,400) g;
insert into public.inventory (company, sku, qty_on_hand, synced_at) values ('gold','ZZT-ON91',30,now()), ('gold','ZZT-NONE',30,now());
insert into public.inventory (company, sku, qty_on_hand, synced_at) select 'gold', 'ZZT-Z-' || g, 100, now() from generate_series(1,400) g;
insert into public.item_category_answers (company, sku, code, name) values ('gold','ZZT-ON91','91','ZZT-BLOCKED'), ('gold','ZZT-NONE','91','ZZT-BLOCKED');
do $$
begin
  perform public.category_control_apply_rules('gold');
  update public.item_catalog set tablet_cat = 'ZZT-BLOCKED', synced_at = now() where company='gold' and sku='ZZT-NONE';  -- typed into the ERP
  perform public.category_control_apply_rules('gold');
  perform public.category_control_apply_rules('gold');
  assert not exists (select 1 from public.cc_targets('gold') where sku in ('ZZT-ON91','ZZT-NONE')), 'an answered 91 is asked again';
  assert (select count(*) from public.item_category_answers where company='gold' and sku in ('ZZT-ON91','ZZT-NONE') and retired_at is null) = 2, 'answers kept';
end $$;

-- 4) renaming the low-stock category keeps what was remembered; a move to a brand-new category is still recorded.
--    Order as the sync does it: names in the catalogue first, then the number list, then the numbers on the items.
insert into public.item_catalog (company, sku, tablet_cat, synced_at) values ('gold','ZZT-REN','ZZT-TOYS',now()), ('gold','ZZT-MOV','ZZT-TOYS',now());
select public.set_item_catalog_codes('gold', '[{"sku":"ZZT-REN","code":"5"},{"sku":"ZZT-MOV","code":"5"}]');
update public.item_catalog set tablet_cat = 'ZZT-BLOCKED', synced_at = now() where company='gold' and sku in ('ZZT-REN','ZZT-MOV');
select public.set_item_catalog_codes('gold', '[{"sku":"ZZT-REN","code":"91"},{"sku":"ZZT-MOV","code":"91"}]');
do $$
declare k text; c text;
begin
  select keep_category, keep_code into k, c from public.item_category_last where company='gold' and sku='ZZT-REN';
  assert k = 'ZZT-TOYS' and c = '5', 'before the rename: ' || coalesce(k,'-') || '/' || coalesce(c,'-');

  -- rename of 91, twice through the catalogue before the number list knows the new name
  update public.item_catalog set tablet_cat = 'ZZT-BLOCKED2', synced_at = now() where company='gold' and sku='ZZT-REN';
  update public.item_catalog set tablet_cat = 'ZZT-BLOCKED2', synced_at = now() where company='gold' and sku='ZZT-REN';
  update public.item_category_codes set description = 'ZZT-BLOCKED2', updated_at = now() where company='gold' and code='91';
  perform public.set_item_catalog_codes('gold', '[{"sku":"ZZT-REN","code":"91"}]');
  update public.item_catalog set synced_at = now() where company='gold' and sku='ZZT-REN';
  select keep_category, keep_code into k, c from public.item_category_last where company='gold' and sku='ZZT-REN';
  assert k = 'ZZT-TOYS' and c = '5', 'rename of 91 overwrote the kept category: ' || coalesce(k,'-') || '/' || coalesce(c,'-');

  -- 91 to a category nobody had before
  update public.item_catalog set tablet_cat = 'ZZT-NEW', synced_at = now() where company='gold' and sku='ZZT-MOV';
  insert into public.item_category_codes (company, level, code, description) values ('gold',7,'7','ZZT-NEW');
  perform public.set_item_catalog_codes('gold', '[{"sku":"ZZT-MOV","code":"7"}]');
  select keep_category, keep_code into k, c from public.item_category_last where company='gold' and sku='ZZT-MOV';
  assert k = 'ZZT-NEW' and c = '7', 'new category not recorded: ' || coalesce(k,'-') || '/' || coalesce(c,'-');
end $$;

-- a company with no number list at all records as before
delete from public.item_category_numbers where company = 'gold';
update public.item_catalog set tablet_cat = 'ZZT-UNNUMBERED', synced_at = now() where company='gold' and sku='ZZT-MOV';
do $$
begin
  assert (select keep_category from public.item_category_last where company='gold' and sku='ZZT-MOV') = 'ZZT-UNNUMBERED', 'no number list';
end $$;
rollback;
