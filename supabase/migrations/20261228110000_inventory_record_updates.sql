-- Daily stock recorder: also record stock rows that a load changes or removes.
--
-- The recorder (20261013140000) watched inserts only. Since the sync's v032 (29 October 2026) a stock load updates the
-- existing rows and then deletes the ones that are no longer in the file, so only newly added items were being recorded
-- and most days held a handful of items. A trigger with a transition table can cover only one event, hence three.

drop trigger if exists inventory_record_update on public.inventory;
create trigger inventory_record_update
  after update on public.inventory
  referencing new table as new_rows
  for each statement
  execute function public.record_inventory_reading();

-- An item that drops out of the stock file has none left: close it at 0 if it was already recorded today.
-- (Not recorded today needs nothing: a day without a row counts as 0.)
create or replace function public.record_inventory_removal()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare d date := (now() at time zone 'Asia/Jerusalem')::date;
begin
  update inventory_daily i set close_qty = 0, close_at = now()
    from old_rows o
   where i.day = d and i.company = o.company and i.sku = o.sku;
  return null;
end;
$function$;
revoke all on function public.record_inventory_removal() from public, anon, authenticated;

drop trigger if exists inventory_record_removal on public.inventory;
create trigger inventory_record_removal
  after delete on public.inventory
  referencing old table as old_rows
  for each statement
  execute function public.record_inventory_removal();
