-- Sellable-days rate: extend the "early arrival" window before each B8 to the first invoice.
-- Owner rule (2026-12-04): goods are often invoiced before their B8 is posted, so the stock report still shows nothing.
-- Today every import counts the 7 days before its date as in stock. New: when the item was invoiced (invoice / delivery
-- note, positive quantity) in the 14 days before the import, the days from that first invoice up to the import date count
-- as in stock too (never fewer than the 7 days of today). Orders never count (the function reads only rep891 invoice files).
-- A rule that counted every single invoiced day was tried and withdrawn: it counts only days that sold, which inflates
-- the rate of slow items (about x2 on average).
-- Done by patching the live definition in place (exact-text replace, fails loudly if the text is not found).
-- After applying: select refresh_item_sellable_rate('<company>') for pupik, mt, gold (the nightly job does it too).
do $mig$
declare
  d text;
  r_old constant text := $t$    select distinct m.item_sku as sku, (m.move_date - g.k) as day
      from stock_moves m cross join generate_series(1, 7) g(k), par
     where m.company = p_company and m.move_kind = 'import' and m.qty > 0
       and m.move_date - g.k between par.w0 and par.w1
       and m.item_sku in (select i.sku from items i)$t$;
  r_new constant text := $t$    select distinct m.item_sku as sku, (m.move_date - g.k) as day
      from (select mv.item_sku, mv.move_date,
                   greatest(7, coalesce(mv.move_date - (select min(sa.day) from sales sa
                                                         where sa.sku = mv.item_sku and sa.qpos > 0
                                                           and sa.day between mv.move_date - 14 and mv.move_date - 1), 0)) as back
              from stock_moves mv
             where mv.company = p_company and mv.move_kind = 'import' and mv.qty > 0) m
      cross join lateral generate_series(1, m.back) g(k), par
     where m.move_date - g.k between par.w0 and par.w1
       and m.item_sku in (select i.sku from items i)$t$;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p
   where p.proname = 'item_sellable_rate' and p.pronamespace = 'public'::regnamespace
     and pg_get_function_identity_arguments(p.oid) = 'p_company text, p_today date';
  if d is null then raise exception 'item_sellable_rate not found'; end if;
  if position('as back' in d) > 0 then return; end if;   -- already patched
  if position(r_old in d) = 0 then raise exception 'item_sellable_rate text is not as expected; not patched'; end if;
  execute replace(d, r_old, r_new);
end
$mig$;
