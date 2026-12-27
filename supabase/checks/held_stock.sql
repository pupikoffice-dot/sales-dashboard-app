-- Warehouse 002 (held stock) access and replace rules. Run on BETA only; everything is rolled back.
begin;

create temp table t_ids on commit drop as
  select role::text as role, min(id::text) as id from public.user_profiles group by role;
grant select on t_ids to authenticated, service_role;

set local role service_role;
select public.replace_held_stock('mt',
  '[{"sku":"ZZZ-1","description":"made up","qty_unalloc":7,"qty_alloc":1},{"sku":"ZZZ-2","description":"made up","qty_unalloc":3,"qty_alloc":0}]'::jsonb,
  '2026-12-27T20:00:00Z');
reset role;

-- every role: only admin and super_admin see rows
do $$
declare r record; n_items int; n_status int;
begin
  for r in select * from t_ids loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n_items from public.held_stock where sku like 'ZZZ-%';
    select count(*) into n_status from public.held_stock_status;
    if r.role in ('admin', 'super_admin') then
      assert n_items = 2 and n_status = 1, r.role || ' should see the list';
    else
      assert n_items = 0 and n_status = 0, r.role || ' must see nothing';
    end if;
    begin
      insert into public.held_stock (company, sku) values ('mt', 'ZZZ-9');
      raise assert_failure using message = r.role || ' could write';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.replace_held_stock('mt', '[]'::jsonb, null);
      raise assert_failure using message = r.role || ' could replace the list';
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
  assert exists (select 1 from t_ids where role not in ('admin', 'super_admin')), 'need a non-admin user to test';
end $$;

-- anon gets nothing at all
do $$
begin
  set local role anon;
  begin
    perform count(*) from public.held_stock;
    raise assert_failure using message = 'anon could read';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

-- a new load replaces the old one; a missing file clears the list and records that there is none
set local role service_role;
select public.replace_held_stock('mt', '[{"sku":"ZZZ-3","qty_unalloc":1,"qty_alloc":0}]'::jsonb, '2026-12-28T06:00:00Z');
reset role;
do $$
begin
  assert (select array_agg(sku) from public.held_stock where company = 'mt') = array['ZZZ-3'], 'old rows kept';
end $$;
set local role service_role;
select public.replace_held_stock('mt', '[]'::jsonb, null);
reset role;
do $$
begin
  assert not exists (select 1 from public.held_stock where company = 'mt'), 'rows kept after missing file';
  assert (select file_modified_at is null and items = 0 from public.held_stock_status where company = 'mt'), 'status wrong';
end $$;

select 'held stock: all checks passed' as t;
rollback;
