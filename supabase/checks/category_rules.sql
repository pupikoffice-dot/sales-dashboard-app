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
