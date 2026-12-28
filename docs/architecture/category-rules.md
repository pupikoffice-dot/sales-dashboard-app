# Category rules (Monkeytime)

An item with no ERP category is not sold. The dashboard works out which items need a category entered and which need it
cleared. It does not write to the ERP: the lists are typed in there by hand.

## The rules

| Item | Result |
|---|---|
| In stock, under 20 units, no category | category 91 (blocked for some clients) |
| In stock, 20 or more, no category | its last category other than 91; if none is known, the inquiry file |
| On 91, restocked to 20 or more | suggestion to restore the earlier category (a person approves); none known: inquiry file |
| No stock, has a category | remove it (services, category `שירות`, never) |
| Exempt item or item-number prefix | left alone, for adding, removing or both |
| Marked pre-sale | not removed until stock arrives |

"In stock" means quantity above zero. `''` and `--` mean no category. A prefix is the text before the first hyphen.

A number uploaded from the inquiry file stays until the ERP shows another category or a new number is uploaded. So an
item answered with 91 is not asked about again. Rejecting a suggestion asks for confirmation; there is no undo.

## Which companies

Only a company with a row in `item_category_settings`. Every other company runs the older category control unchanged.
Switch on: `supabase/scripts/category_rules_enable_mt.sql` (switching off is described at its top).

## Database (migrations `20261231100000` to `20261231150000`)

- Tables: `item_category_settings`, `item_category_exemptions`, `item_category_numbers` (number and name, only ever added
  to), `item_category_answers` (numbers uploaded from the inquiry file). Service role only.
- `item_category_last.keep_category`: last category other than 91. A name with no known number does not replace it (it
  could be 91 renamed); it is recorded once the number arrives.
- `cc_targets(company)` is the one place that holds the rule table. Evaluation, screen and email all read it.
- `category_control_apply_rules` queues the result; it runs inside the existing category control evaluation, so stale or
  half-loaded files change nothing. A large batch is held until an admin approves it.
- Screen calls: `get_category_rules`, `category_rules_decide`, `category_rules_add_keep`, `category_rules_remove_keep`,
  `category_rules_upload`. Upload and exemptions need an admin; approving a suggestion and pre-sale need category write
  permission.
- Email: `data_health_category_inquiry` (service role).

## Screen and email

Items, Category control, Monkeytime: Update, Needs category, Remove, Exemptions and pre-sale, History. The morning mail
sends Monkeytime the inquiry file instead of the plain no-category list; the file filled in can be uploaded as it is.
The sheet and column names are shared between `src/lib/categoryRules.ts` and the edge function's `emails.ts` (a test
keeps them equal).

## Tests

- SQL: `supabase/checks/category_rules.sql`, one section at a time on BETA (each rolls itself back).
- App: `src/lib/categoryRules.test.ts`, the panel tests under `src/components/sales/`, `src/lib/dataHealth/emails.test.ts`.
