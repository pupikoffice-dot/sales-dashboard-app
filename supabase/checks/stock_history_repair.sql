-- Check for 20261229100000_stock_history_repair. Runs on made-up readings inside one transaction and rolls back:
-- nothing is kept. Fails with an exception naming the first rule that does not hold. Run on BETA only.
begin;

delete from inventory_daily;

create temp table t_rows (day date, company text, sku text, open_qty numeric, open_at timestamptz, close_qty numeric, close_at timestamptz) on commit drop;

-- 13/10: a wrong load (Monkeytime's file recorded as Pupik's) and one right item
insert into t_rows values (date '2026-10-13', 'pupik', 'ZT-P-3', 10, '2026-10-13 13:20+03', 10, '2026-10-13 13:20+03');
insert into t_rows select date '2026-10-13', 'pupik', 'FNK-ZT-' || n, 5, '2026-10-13 12:44+03', 5, '2026-10-13 22:40+03' from generate_series(1, 600) n;
-- (on 13/10 a second wrong load later the same day updated those rows)
-- 14/10: wrong load first, right load later; one item is in both files
insert into t_rows select date '2026-10-14', 'pupik', 'FNK-ZT-' || n, 5, '2026-10-14 12:44+03', 5, '2026-10-14 12:44+03' from generate_series(1, 600) n;
insert into t_rows values (date '2026-10-14', 'pupik', 'ZT-SHARED', 5, '2026-10-14 12:44+03', 77, '2026-10-14 23:41+03');
insert into t_rows select date '2026-10-14', 'pupik', 'ZT-P-' || n, 10, '2026-10-14 13:20+03', 10, '2026-10-14 13:20+03' from generate_series(1, 900) n;
-- 28/10: a full day
insert into t_rows select date '2026-10-28', 'pupik', 'ZT-P-' || n, case when n = 1 then 20 else 10 end, '2026-10-28 08:00+03', case when n = 1 then 20 else 10 end, '2026-10-28 08:00+03' from generate_series(1, 900) n;
-- 29/10: one item recorded only
insert into t_rows values (date '2026-10-29', 'pupik', 'ZT-P-2', 99, '2026-10-29 08:00+03', 99, '2026-10-29 08:00+03');

-- Rules for the calculated days. Full readings: 28/10 and 31/10, then 21/12 and 27/12 (Monkeytime).
-- M-1 order, M-2 Pupik order for a Monkeytime-only item, M-3 item Pupik stocks too, M-4 credit,
-- M-5 estimate outside the two real readings, M-6 import that is in neither reading (held goods).
insert into t_rows select date '2026-10-28', 'mt', 'ZT-M-' || n, 50, '2026-10-28 08:00+03', 50, '2026-10-28 08:00+03' from generate_series(7, 506) n;
insert into t_rows
select d.day, 'mt', v.sku, v.qty, d.day + time '08:00', v.qty, d.day + time '08:00'
  from (values (date '2026-10-28'), (date '2026-10-31'), (date '2026-12-21'), (date '2026-12-27')) d(day)
  join lateral (values ('ZT-M-1', case when d.day = '2026-10-28' then 50 else 42 end),
                       ('ZT-M-2', case when d.day = '2026-10-28' then 50 else 45 end),
                       ('ZT-M-3', 50),
                       ('ZT-M-4', case when d.day = '2026-10-28' then 50 else 53 end),
                       ('ZT-M-5', case when d.day = '2026-10-28' then 50 else 45 end)) v(sku, qty) on true;
insert into t_rows select d.day, 'mt', 'ZT-M-' || n, 50, d.day + time '08:00', 50, d.day + time '08:00'
  from (values (date '2026-10-31'), (date '2026-12-21'), (date '2026-12-27')) d(day), generate_series(7, 506) n;
insert into t_rows values (date '2026-10-28', 'pupik', 'ZT-M-3', 10, '2026-10-28 08:00+03', 10, '2026-10-28 08:00+03');
insert into t_rows select date '2026-10-31', 'pupik', 'ZT-P-' || n, case when n = 1 then 25 else 10 end, '2026-10-31 08:00+03', case when n = 1 then 25 else 10 end, '2026-10-31 08:00+03' from generate_series(1, 900) n;
insert into t_rows values (date '2026-10-31', 'pupik', 'ZT-NEW', 3, '2026-10-31 08:00+03', 3, '2026-10-31 08:00+03'),
                          (date '2026-10-31', 'pupik', 'ZT-M-3', 6, '2026-10-31 08:00+03', 6, '2026-10-31 08:00+03');

-- M-7 Pupik stocked it around the gap but not in its latest reading; one Monkeytime reading recorded on 24/12
insert into t_rows values (date '2026-10-28', 'pupik', 'ZT-M-7', 10, '2026-10-28 08:00+03', 10, '2026-10-28 08:00+03'),
                          (date '2026-10-31', 'pupik', 'ZT-M-7', 6, '2026-10-31 08:00+03', 6, '2026-10-31 08:00+03'),
                          (date '2026-12-24', 'mt', 'ZT-M-1', 0, '2026-12-24 08:00+03', 0, '2026-12-24 08:00+03');
insert into t_rows select date '2026-11-02', 'pupik', 'ZT-P-' || n, 10, '2026-11-02 08:00+03', 10, '2026-11-02 08:00+03' from generate_series(1, 900) n;

insert into inventory_daily (day, company, sku, open_qty, open_at, close_qty, close_at)
select day, company, sku, open_qty, open_at, close_qty, close_at from t_rows;

insert into stock_moves (company, move_date, move_kind, item_sku, qty, source_file) values
  ('pupik', '2026-10-29', 'import', 'ZT-P-1', 5, 'check'),
  ('pupik', '2026-10-29', 'import', 'ZT-NEW', 3, 'check');

insert into stock_moves (company, move_date, move_kind, item_sku, qty, source_file) values
  ('mt', '2026-10-29', 'import', 'ZT-M-6', 100, 'check');
insert into sales_lines (company, line_source, doc_type, line_date, year, month, client_id, item_sku, qty, cash) values
  ('mt',    '722-order',   null, '2026-10-29', 2026, 10, 'ZT-C', 'ZT-M-1',  8,  80),
  ('mt',    'rep891mt',    null, '2026-10-29', 2026, 10, 'ZT-C', 'ZT-M-1',  8,  80),
  ('pupik', '722-order',   null, '2026-10-29', 2026, 10, 'ZT-C', 'ZT-M-2',  5,  50),
  ('pupik', '722-order',   null, '2026-10-29', 2026, 10, 'ZT-C', 'ZT-M-3',  4,  40),
  ('mt',    'rep891mt',    '14', '2026-10-29', 2026, 10, 'ZT-C', 'ZT-M-4', -3, -30),
  ('mt',    '722-order',   null, '2026-10-29', 2026, 10, 'ZT-C', 'ZT-M-5', 30, 300),
  ('pupik', '722-order',   null, '2026-10-29', 2026, 10, 'ZT-C', 'ZT-M-7',  4,  40);

-- M-1 is in the held warehouse: left out of 20-21/12. The list is taken once; a later change does not move it.
delete from held_stock;
delete from stock_hidden_days;
insert into held_stock (company, sku, qty_unalloc) values ('mt', 'ZT-M-1', 5);

select repair_misfiled_stock_readings();
select mark_stock_gap_days();
select mark_held_stock_days();
insert into held_stock (company, sku, qty_unalloc) values ('mt', 'ZT-M-2', 5);
select mark_held_stock_days();
select rebuild_stock_daily('pupik', date '2026-10-01');
select rebuild_stock_daily('mt', date '2026-10-01');

do $check$
declare
  function_result jsonb;
begin
  if exists (select 1 from inventory_daily where company = 'pupik' and sku like 'FNK-ZT-%') then
    raise exception 'wrong-load rows are still filed under pupik'; end if;
  if (select count(*) from inventory_daily where company = 'mt' and day = '2026-10-14' and sku like 'FNK-ZT-%' and close_qty = 5) <> 600 then
    raise exception 'wrong-load rows did not move to mt'; end if;
  if not exists (select 1 from inventory_daily where company = 'pupik' and day = '2026-10-14' and sku = 'ZT-SHARED' and open_qty = 77 and close_qty = 77) then
    raise exception 'shared item did not keep the pupik figure'; end if;
  if not exists (select 1 from inventory_daily where company = 'mt' and day = '2026-10-14' and sku = 'ZT-SHARED' and close_qty = 5) then
    raise exception 'shared item did not give mt its figure'; end if;
  if (select count(*) from stock_gap_days where company = 'pupik' and day in ('2026-10-13', '2026-10-29')) <> 2
     or exists (select 1 from stock_gap_days where company = 'pupik' and day in ('2026-10-14', '2026-10-28')) then
    raise exception 'incomplete days are marked wrongly'; end if;
  if not exists (select 1 from stock_daily where company = 'pupik' and day = '2026-10-29' and sku = 'ZT-P-1' and close_qty = 25 and estimated) then
    raise exception 'gap day: last reading plus import not calculated'; end if;
  if not exists (select 1 from stock_daily where company = 'pupik' and day = '2026-10-29' and sku = 'ZT-P-2' and close_qty = 99 and not estimated) then
    raise exception 'gap day: a recorded item was overwritten'; end if;
  if not exists (select 1 from stock_daily where company = 'pupik' and day = '2026-10-29' and sku = 'ZT-NEW' and close_qty = 3 and estimated) then
    raise exception 'gap day: newly imported item missing'; end if;
  if not exists (select 1 from stock_daily where company = 'pupik' and day = '2026-10-29' and sku = 'ZT-P-3' and close_qty = 10 and estimated) then
    raise exception 'gap day: unchanged item not carried'; end if;
  if not exists (select 1 from stock_daily where company = 'pupik' and day = '2026-10-13' and sku = 'ZT-P-3' and close_qty = 10 and estimated)
     or exists (select 1 from stock_daily where company = 'pupik' and day = '2026-10-13' and sku like 'FNK-ZT-%') then
    raise exception 'history before the first full day is not anchored on it'; end if;
  -- rules for the calculated days
  if not exists (select 1 from stock_daily where company = 'mt' and day = '2026-10-29' and sku = 'ZT-M-1' and close_qty = 42 and estimated) then
    raise exception 'an order must reduce stock once, its invoice not again'; end if;
  if not exists (select 1 from stock_daily where company = 'mt' and day = '2026-10-29' and sku = 'ZT-M-2' and close_qty = 45) then
    raise exception 'a Pupik order for a Monkeytime-only item must reduce Monkeytime stock'; end if;
  if exists (select 1 from stock_daily where company = 'pupik' and sku = 'ZT-M-2') then
    raise exception 'a Monkeytime-only item must not appear in Pupik stock'; end if;
  if not exists (select 1 from stock_daily where company = 'mt' and day = '2026-10-29' and sku = 'ZT-M-3' and close_qty = 50)
     or not exists (select 1 from stock_daily where company = 'pupik' and day = '2026-10-29' and sku = 'ZT-M-3' and close_qty = 6) then
    raise exception 'a Pupik order for an item Pupik stocks must reduce Pupik stock only'; end if;
  if not exists (select 1 from stock_daily where company = 'mt' and day = '2026-10-29' and sku = 'ZT-M-4' and close_qty = 53) then
    raise exception 'a credit must add back to stock'; end if;
  if not exists (select 1 from stock_daily where company = 'mt' and day = '2026-10-29' and sku = 'ZT-M-5' and close_qty = 45) then
    raise exception 'an estimate must stay between the real readings around it'; end if;
  if exists (select 1 from stock_daily where company = 'mt' and sku = 'ZT-M-6' and close_qty > 0) then
    raise exception 'goods in neither real reading must not be estimated into stock'; end if;
  if not exists (select 1 from stock_daily where company = 'mt' and day = '2026-10-29' and sku = 'ZT-M-7' and close_qty = 50)
     or not exists (select 1 from stock_daily where company = 'pupik' and day = '2026-10-29' and sku = 'ZT-M-7' and close_qty = 6) then
    raise exception 'an item Pupik stocked around the day stays a Pupik item'; end if;
  if exists (select 1 from stock_daily where company = 'mt' and day between '2026-12-22' and '2026-12-26') then
    raise exception 'Monkeytime 22-26/12 must stay empty'; end if;
  if not exists (select 1 from stock_daily where company = 'mt' and estimated and day = '2026-11-01') then
    raise exception 'other Monkeytime days must still be calculated'; end if;
  if not exists (select 1 from stock_daily where company = 'pupik' and estimated and day = '2026-12-23') then
    raise exception 'Pupik 22-26/12 must still be calculated'; end if;
  if exists (select 1 from stock_daily where company = 'mt' and sku = 'ZT-M-1' and day between '2026-12-20' and '2026-12-21') then
    raise exception 'a held item must be left empty on 20-21/12'; end if;
  if not exists (select 1 from stock_daily where company = 'mt' and sku = 'ZT-M-1' and day = '2026-10-29') then
    raise exception 'a held item must keep its other days'; end if;
  if (select count(*) from stock_daily where company = 'mt' and sku = 'ZT-M-2' and day between '2026-12-20' and '2026-12-21') <> 2 then
    raise exception 'other items must stay on 20-21/12, and the held list must not change later'; end if;
  function_result := repair_misfiled_stock_readings();
  if (function_result->>'moved_to_mt')::int <> 0 or (function_result->>'removed_from_pupik')::int <> 0 then
    raise exception 'second run changed data'; end if;
end
$check$;

-- Selling rate: a day with no history, or an item left out on purpose, is unknown and not "out of stock".
delete from stock_daily where company = 'mt';
delete from stock_hidden_days;
insert into stock_daily (company, sku, day, close_qty, estimated)
select 'mt', v.sku, g.d::date, 50, false
  from generate_series(date '2030-01-01', date '2030-01-13', interval '1 day') g(d), (values ('ZT-S'), ('ZT-O')) v(sku)
 where g.d::date <> date '2030-01-07' and not (v.sku = 'ZT-S' and g.d::date = date '2030-01-08');
insert into stock_hidden_days (company, sku, day) values ('mt', 'ZT-S', '2030-01-08');
insert into sales_lines (company, line_source, line_date, year, month, client_id, item_sku, qty, cash)
values ('mt', 'rep891mt', '2030-01-02', 2030, 1, 'ZT-C', 'ZT-S', 5, 50);

do $check$
declare r record;
begin
  select * into r from item_sellable_rate('mt', date '2030-01-15') where sku = 'ZT-S';
  if r.sku is null then raise exception 'selling rate: test item missing'; end if;
  if r.low_days <> 0 then raise exception 'selling rate: days without history counted as out of stock'; end if;
  if has_function_privilege('authenticated', 'public.get_stock_daily(text,date,date)', 'execute') then
    raise exception 'raw stock readings are still open to signed-in users'; end if;
end
$check$;

select 'stock history repair: all checks passed' as result;
rollback;
