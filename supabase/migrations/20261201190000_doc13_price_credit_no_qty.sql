-- Document type 13 = price credit note (a bonus). It changes the money only, never the quantity.
-- Rule (owner, 2026-12-01): everywhere in the dashboard, type 13 lines carry qty = 0 and keep their cash.
-- Done at the source so every report, list, stock rebuild and the order engine sees the same thing:
--   1. a trigger forces qty = 0 for doc_type '13' on every insert/update (so each future sync is covered);
--   2. a one-time update fixes the lines already stored.
-- The original quantity from the ERP report is not kept (owner: disregard it).
-- After applying: run refresh_purchase_facts for each company, and the stock_daily rebuild, so derived tables follow.

create or replace function public.sales_lines_doc13_zero_qty()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.doc_type = '13' then
    new.qty := 0;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sales_lines_doc13_zero_qty on public.sales_lines;
create trigger trg_sales_lines_doc13_zero_qty
  before insert or update of qty, doc_type on public.sales_lines
  for each row execute function public.sales_lines_doc13_zero_qty();

update public.sales_lines set qty = 0 where doc_type = '13' and qty <> 0;
