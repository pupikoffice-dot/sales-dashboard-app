-- Check for 20261231210000_client_this_month. Made-up rows, everything is rolled back. Run on BETA only.
begin;

insert into public.sales_lines (company, client_id, item_sku, item_name, line_date, year, month, qty, cash, line_source) values
  ('pupik', 'ZZTEST-CM', 'ZZCM-A', 'made up A', '2026-12-05', 2026, 12, 2, 100, 'rep891-test'),
  ('pupik', 'ZZTEST-CM', 'ZZCM-A', 'made up A', '2025-12-10', 2025, 12, 1, 70, 'rep891-test'),
  ('grow',  'ZZTEST-CM', 'ZZCM-A', 'made up A', '2025-12-02', 2025, 12, 1, 30, 'rep891-test'),
  ('pupik', 'ZZTEST-CM', 'ZZCM-A', 'made up A', '2025-12-31', 2025, 12, 9, 1000, 'rep891-test'),
  ('pupik', 'ZZTEST-CM', '104',    'made up discount', '2026-12-03', 2026, 12, 1, -10, 'rep891-test'),
  ('pupik', 'ZZTEST-CM', 'ZZCM-B', 'made up B', '2026-12-20', 2026, 12, 3, 60, '721-open-order'),
  ('pupik', 'ZZTEST-CM', 'ZZCM-B', 'made up B', '2026-12-21', 2026, 12, 1, 20, '720-open-delivery');

-- stock: Pupik's own, Monkeytime's for what Pupik lacks, and never warehouse 002 (held_stock)
insert into public.inventory (company, sku, qty_on_hand) values
  ('pupik', 'ZZCM-A', 7), ('mt', 'ZZCM-A', 3), ('mt', 'ZZCM-B', 4);
insert into public.held_stock (company, sku, qty_unalloc) values ('mt', 'ZZCM-A', 500), ('mt', 'ZZCM-B', 500);

do $$
declare u uuid; res jsonb; a jsonb; b jsonb;
begin
  for u in select id from auth.users loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', u::text, true);
    exit when is_super_admin() and (get_dashboard_access(u)).companies @> array['pupik', 'grow'];
  end loop;
  assert is_super_admin(), 'no super admin found to run the check as';

  res := get_client_month('pupik', 'ZZTEST-CM', null, '2026-12-29');
  select x into a from jsonb_array_elements(res->'items') x where x->>'sku' = 'ZZCM-A';
  select x into b from jsonb_array_elements(res->'items') x where x->>'sku' = 'ZZCM-B';

  assert (a->>'cur')::numeric = 100, 'this month: ' || a::text;
  assert (a->>'ly')::numeric = 100, 'same days last year, Grow included, 31/12 left out: ' || a::text;
  assert (a->>'usualByNow')::numeric = 8.33, 'usual by this day: ' || a::text;
  assert (a->>'usualMonth')::numeric = 91.67, 'usual month: ' || a::text;
  assert (a->>'prevDates')::int = 3 and a->>'lastPrev' = '2025-12-31', 'purchase days: ' || a::text;
  assert (b->>'orderedQty')::numeric = 3 and (b->>'sentCash')::numeric = 20 and (b->>'cur')::numeric = 0, 'orders and deliveries are not sales: ' || b::text;
  assert (select (x->>'other')::boolean from jsonb_array_elements(res->'items') x where x->>'sku' = '104'), 'number code not marked';
  assert (res->>'months')::int = 12, 'months: ' || (res->>'months');

  assert (a->>'stock')::numeric = 7 and (a->>'stockMt')::numeric = 3, 'own and Monkeytime stock, held left out: ' || a::text;
  assert (b->>'stock')::numeric = 0 and (b->>'stockMt')::numeric = 4, 'no Pupik row is 0, Monkeytime kept apart: ' || b::text;
  assert (select count(*) from jsonb_array_elements(res->'items') x where x->>'sku' = 'ZZCM-A') = 1, 'item listed twice';
  res := get_client_month('mt', 'ZZTEST-CM', null, '2026-12-29');
  assert not exists (select 1 from jsonb_array_elements(res->'items') x where x->>'stockMt' is not null), 'mt card has no second stock figure';

  -- a signed-in id with no dashboard access gets nothing
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  assert get_client_month('pupik', 'ZZTEST-CM') is null, 'a user without access got data';
end $$;

do $$
begin
  set local role anon;
  begin
    perform public.get_client_month('pupik', 'ZZTEST-CM');
    raise assert_failure using message = 'anon could run it';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

rollback;
