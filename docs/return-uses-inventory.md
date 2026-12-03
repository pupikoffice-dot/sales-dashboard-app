# Uses of returns - inventory (2026-12-01)

Admin > Tables > Return reasons > "Uses of returns". Migrations: `20261201170000_return_uses_core.sql`,
`20261201170100_return_uses_wire_readers.sql`. UI: `src/pages/admin/tables/ReturnUsesSection.tsx`, `src/lib/returnUses.ts`.

## How it works
- `return_uses` = catalogue of places. `return_use_settings` = the owner's choices (only differences from today's rule; no row = unchanged).
  `return_use_settings_log` = audit (who, when, old, new). Writes only through `save_return_use_setting` (super admin).
- `purchase_return_lines` = every document-14 credit line summed per client / item / month / reason, rebuilt by `refresh_purchase_facts`.
- `pf_for_use(use, company)` = `purchase_facts` as one place sees it. No setting: identical to `purchase_facts`. With a setting, credit lines of
  un-ticked reasons move from "returned" to "sold" (negative), the same thing the global rule already does. Net sales never change.
- `return_line_counts(company, use, client, sku, date, qty)` = same decision for line-by-line lists.
- Not adjusted per place: `docs_sold`, `docs_returned`, first/last date (counts of documents, not amounts).
- Document type 18 stays "sold" everywhere (no reasons, not in report 855); shown disabled in the table.

## Places
| Place | Data it reads | Status |
|---|---|---|
| Client card (returns box, years table, rate, vs last year, same period) | `get_client_card`, `get_client_vs_last_year`, `get_client_same_period` | wired (`client_card`) |
| Client card > returns list, client item sales (isReturn) | `get_returns_detail`, `get_client_item_sales` | wired (same place as the card) |
| Chain card (same boxes) | same functions, `chain:` ids | wired (`chain_card`) |
| Item card (returned qty, rate, months chart, vs last year, returns list) | `get_item_card`, `get_item_vs_last_year`, `get_returns_detail` | wired (`item_card`) |
| Yearly data | `get_yearly_overview` | wired (`yearly_overview`) |
| Year detail (monthly) | `get_yearly_detail` | wired (`yearly_detail`) |
| Order recommendation (sold qty, 3-month returned qty) | `order_engine` | wired (`order_reco`) |
| Search lists, chain store table, margin boxes, monthly margin store (Oversight / Monthly data), expenses revenue, margin exceptions, sellable rate, client months/top items/brands | sold minus returned, or raw lines | unaffected by construction (net never changes) |
| Oversight returns KPI + top 10 (month to date) | browser, from 855 report rows (`returns-<co>`), loaded without reason | not controlled yet (needs the shared sales page loader to carry the reason) |
| Client credit check | lists every credit line with its own reason | not controlled yet |
| Deals per range, MTD client ledger, Sales specifics | documents types 11-19 as issued | not controlled yet (no return figure) |
