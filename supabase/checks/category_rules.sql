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
