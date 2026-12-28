-- Switch the category rules ON for Monkeytime. Run once, by hand, after migrations 20261231100000-150000.
-- Exemptions go in first, so no run can ever see the settings without them.
-- (Category_exemptions.xlsx held no single-item rows for mt on 2026-12-28, only these prefixes.)
--
-- Switch OFF again (the second statement clears what the rules queued, so the old screen does not show it):
--   delete from public.item_category_settings where company = 'mt';
--   update public.item_category_actions set status = 'cancelled', updated_at = now()
--    where company = 'mt' and status in ('pending', 'proposed');

begin;

insert into public.item_category_exemptions (company, report, match, value, note)
select 'mt', 'both', 'prefix', p, 'starting list'
from unnest(array['DFZ','PRM','ALN','ASD','BBG','FFG','BAN','IRNS','MFT','SMBD']) p
on conflict do nothing;

insert into public.item_category_settings (company, low_stock_limit, low_stock_code, never_remove)
values ('mt', 20, '91', '{שירות}')
on conflict (company) do nothing;

commit;
