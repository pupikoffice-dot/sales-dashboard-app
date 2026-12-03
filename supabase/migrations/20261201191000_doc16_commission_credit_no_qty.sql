-- Document type 16 = chain store commission credit note. Money only, never quantity.
-- Rule (owner, 2026-12-01): same as type 13 (20261201190000): qty = 0 for type 16 lines everywhere, cash kept.
-- The trigger from the type 13 migration is widened to both types, and stored type 16 lines are fixed once.
-- After applying: run refresh_purchase_facts for each company and the stock_daily rebuild.
-- Note: the 855 "credit_note" source lines are not touched (they feed return reasons only, not sales or stock).

create or replace function public.sales_lines_doc13_zero_qty()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.doc_type in ('13', '16') then
    new.qty := 0;
  end if;
  return new;
end;
$$;

update public.sales_lines set qty = 0 where doc_type = '16' and qty <> 0;
