-- Check for 20261231200000_stock_early_history. Runs on made-up readings inside one transaction and rolls back:
-- nothing is kept. Fails with an exception naming the first rule that does not hold. Run on BETA only.
begin;

delete from inventory_daily;
delete from stock_gap_days;
delete from stock_hidden_days;

-- first full reading of both companies: 14/10
-- E-1 held by Monkeytime, not stocked by Pupik; E-2 stocked by both; E-3 listed by Monkeytime but never in stock there
insert into inventory_daily (day, company, sku, open_qty, open_at, close_qty, close_at)
select date '2026-10-14', 'mt', v.sku, v.qty, timestamptz '2026-10-14 08:00+03', v.qty, timestamptz '2026-10-14 08:00+03'
  from (values ('ZT-E-1', 50), ('ZT-E-2', 50), ('ZT-E-3', 0)) v(sku, qty);
insert into inventory_daily (day, company, sku, open_qty, open_at, close_qty, close_at)
select date '2026-10-14', 'mt', 'ZT-M-' || n, 1, timestamptz '2026-10-14 08:00+03', 1, timestamptz '2026-10-14 08:00+03' from generate_series(1, 500) n;
insert into inventory_daily (day, company, sku, open_qty, open_at, close_qty, close_at)
values (date '2026-10-14', 'pupik', 'ZT-E-2', 10, '2026-10-14 08:00+03', 10, '2026-10-14 08:00+03');
insert into inventory_daily (day, company, sku, open_qty, open_at, close_qty, close_at)
select date '2026-10-14', 'pupik', 'ZT-P-' || n, 1, timestamptz '2026-10-14 08:00+03', 1, timestamptz '2026-10-14 08:00+03' from generate_series(1, 900) n;
-- E-4 first in stock at Monkeytime after the rule's fixed date: its old history must stay with Pupik
insert into inventory_daily (day, company, sku, open_qty, open_at, close_qty, close_at)
values (date '2027-01-05', 'mt', 'ZT-E-4', 9, '2027-01-05 08:00+02', 9, '2027-01-05 08:00+02');

-- E-1: Pupik books a purchase from Monkeytime and sells on a later day, then takes 2 back
insert into stock_moves (company, move_date, move_kind, item_sku, qty, source_file) values
  ('pupik', '2026-10-05', 'local_purchase', 'ZT-E-1', 20, 'check');
insert into sales_lines (company, line_source, doc_type, line_date, year, month, client_id, item_sku, qty, cash) values
  ('pupik', 'rep891pupik', null, '2026-10-12', 2026, 10, 'ZT-C', 'ZT-E-1', 30, 300),
  ('pupik', 'rep891pupik', '14', '2026-10-13', 2026, 10, 'ZT-C', 'ZT-E-1', -2, -20),
  ('pupik', 'rep891pupik', null, '2026-10-12', 2026, 10, 'ZT-C', 'ZT-E-2',  4,  40),
  ('pupik', 'rep891pupik', null, '2026-10-12', 2026, 10, 'ZT-C', 'ZT-E-3',  5,  50),
  ('pupik', 'rep891pupik', null, '2026-10-12', 2026, 10, 'ZT-C', 'ZT-E-4',  6,  60);

select rebuild_stock_daily('pupik', date '2026-10-01');
select rebuild_stock_daily('mt', date '2026-10-01');

do $check$
declare
  q numeric;
begin
  if exists (select 1 from stock_daily where company = 'pupik' and sku = 'ZT-E-1' and close_qty <> 0) then
    raise exception 'a Monkeytime-only item must not appear in Pupik early stock'; end if;
  select close_qty into q from stock_daily where company = 'mt' and sku = 'ZT-E-1' and day = '2026-10-10';
  if q is distinct from 78 then
    raise exception 'Pupik sales and credits of a Monkeytime-only item must move Monkeytime stock: 10/10 is %, not 78', q; end if;
  select close_qty into q from stock_daily where company = 'pupik' and sku = 'ZT-E-2' and day = '2026-10-10';
  if q is distinct from 14 then raise exception 'an item Pupik stocks stays a Pupik item: 10/10 is %, not 14', q; end if;
  select close_qty into q from stock_daily where company = 'mt' and sku = 'ZT-E-2' and day = '2026-10-10';
  if q is distinct from 50 then raise exception 'an item Pupik stocks must not move Monkeytime stock: %', q; end if;
  select close_qty into q from stock_daily where company = 'pupik' and sku = 'ZT-E-3' and day = '2026-10-10';
  if q is distinct from 5 then raise exception 'an item Monkeytime never had stays a Pupik item: %', q; end if;
  select close_qty into q from stock_daily where company = 'pupik' and sku = 'ZT-E-4' and day = '2026-10-10';
  if q is distinct from 6 then raise exception 'later Monkeytime stock must not rewrite old Pupik days: %', q; end if;
end
$check$;

select 'early stock history: all checks passed' as result;
rollback;
