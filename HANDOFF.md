# HANDOFF — sales-dashboard-app

## Current State
_Last updated: 2026-09-30 18:23:19 by Cursor_

**Status:** Active  
**Phase:** v2.8 live on production (Omega); beta work line is 2.9 (sidebar and user-editor work, not promoted)

- Works now: Production (Omega) at sales-dashboard-app-omega.vercel.app — version **2.8** (promote commit **a82898b**; DB active_version 2.8)
- Works now: Beta at pupik-sales-dashboard-beta.vercel.app — **2.9 · beta**, aliased to the latest sidebar editor deploy (commit **b766515**)
- Works now: **Operations** sidebar section with **Deliveries** page (opt-in module, per user in Admin → Users) — per company (Pupik, then Monkeytime, never combined) a yearly cartons chart and a yearly pallets chart for the last 12 months, each with total, average per month (dashed line) and linear trend line with monthly slope
- Works now: Deliveries **client / agent boxes** — under each company, add a box for any client or agent (searchable picker listing all of them, most cartons first, with a count); each box shows the same two yearly charts for that client or agent; boxes are saved per user account (same on every device), removable, hidden add/remove while previewing another user
- Works now: rep893 delivery logistics data (cartons and pallets per delivery line, now including agent names) loaded from the office data share by the hourly sync, plus a narrow refresh option; access scoped by the user's companies and agents
- Works now: **Delivery notes (720)** opt-in per user — Admin Oversight checkboxes **Sales MTD** + **Delivery notes**; shared gate requires both; applies to every user, not specific logins
- Works now: Classic Oversight and Sales Manager / Sales Agent suite — stacked Sales MTD bar stays inline; a button with the delivery total opens a popup listing every MTD delivery note document (newest first); tapping a document shows its lines with a back button
- Works now: Popup is a bottom sheet on phones (full width, safe-area padding, larger close button, Lines column hidden on narrow screens); closes via ✕, tapping outside, or Esc
- Works now: Stock page, classic company filter, Gold WMS from Pupik, Arrange, suites, year graph, intercompany
- Works now: **Arrange** limited to super admin and users with the admin role (kadima roy super admin; Avishai and roypupik admin); Dudi changed to manager, so he no longer sees Arrange (user confirmed fixed); dashboard data unaffected since it follows dashboard permissions, not role
- Works now: Select Items sorted A–Z by SKU, with a SKU prefix box that drops non-matches
- Works now: Sidebar text filters clear checks on the first keystroke, keep the matches when the box is erased, and add the next search on top
- Works now: Per-user **Hide in sidebar** (admin and super admin) — Navigation buttons (Oversight through Export), Deliveries, and the filter buttons; a check hides the button and leaves the module itself
- Works now: User editor is a closed dropdown per group, including the hide groups and the class permission groups
- Works now: Legacy backup unchanged on `legacy` branch
- In progress: Monkeytime category rules (2026-12-28), built on branch `feature/category-rules`, database changes on BETA only, not merged, not deployed, not switched on. See `docs/architecture/category-rules.md`
- Blocked: Dashboard sales data is stuck on 29 Sep (Monkeytime sales on 28 Sep). Hourly sync is succeeding, but Pupik and Monkeytime reports are still loaded from Drive, and those copies were last updated yesterday evening. Today's files are already on the office data share. Only Goldbug sales is read from that share. GitHub promote workflow still needs Supabase repo secrets (Action fails on each promote; steps done by hand)
- Next up: Point the Pupik and Monkeytime sync at the office share the same way Goldbug already works, then run a refresh so 30 Sep shows up. Continue 2.9 work on beta; promote only when asked

### CORE RULES (suite)

1. **Oversight ⊥ Sidebar** — filters/Apply never change Oversight; Oversight never changes sidebar.
2. **Companies never combined** — multi-company users see company blocks one after another. Never sum KPIs across companies. Goals stay agent-level.
3. **Alone / Vs** — Alone default (per-agent windows). Vs replaces those with comparison view for the first-ship KPI subset.

### Version vs channel (locked)

| Concept | Meaning | Today |
|--------|---------|--------|
| **Version** | Product release line (`1.0`, `2.0`, `2.1`…) | Production live = **2.8** (DB). Beta work line = **2.9** |
| **Channel** | Where you iterate: production (stable) vs **beta** (next work) | `main` / prod URL vs `beta` / `pupik-sales-dashboard-beta.vercel.app` |

- **Beta** = working iteration of the next (or in-progress) version. Title: `{productVersion} · beta`.
- **Production** = stable live. Title: DB `app_runtime_config.active_version` only.
- Default new work lands on `beta` unless user explicitly asks for production / `main`.
- After promote: bump `BETA_PRODUCT_VERSION` / `VITE_PRODUCT_VERSION` on beta for the next work line.

Code: `src/lib/appChannel.ts`

---

## Phase 2 — Server-filtered cost/price data (not implemented)

Phase 1 hides Cost, Total Cost, Price, and cost-based charts in the UI only. The browser still downloads full `data.json` including `costRows` and `priceRows` from rep907. A technical user could read those in DevTools.

**Follow-up:** Edge function or split data bundles so users without `show_item_cost` never receive `costRows`, and users without `show_client_profit` never receive `priceRows`. CSV/XLS exports must respect the same flags. Add calculated profit/margin columns gated by `show_client_profit`.

---

## Session Log

### 2026-09-30 18:23:19 — Cursor
**Done:**
- Checked why the dashboard is not updating: the hourly sync is healthy (last run 18:00, finished 18:12, no error) and the database has no sales dated 30 Sep
- Pupik sales and orders stop on 29 Sep; Monkeytime sales stop on 28 Sep
- Drive copies of those reports were last changed yesterday evening; the office data share already has today's files (updated about 17:30–18:10)
- Goldbug is the only sales file the sync reads from the office share, so the rest of the dashboard never sees today's export

**Decisions:**
- No code change yet — user asked for the cause only
- Fix, when asked, is to load Pupik and Monkeytime from the office share the same way Goldbug already is, then refresh

**Next:**
- Point Pupik and Monkeytime sync at the office share and run a refresh

---

### 2026-09-30 10:54:01 — Cursor
**Done:**
- Select Items: SKU prefix box that drops non-matches, and the item list sorted A–Z by SKU
- Sidebar text filters: the first keystroke clears checks, matches stay when the box is erased, and the next search adds to them
- Per-user Hide in sidebar for admin and super admin, now including the navigation buttons and Deliveries as well as the filter buttons
- User editor collapsed into a closed dropdown per group, including the hide groups and the class permission groups
- Shipped on beta only; beta URL pointed at the new deploy

**Decisions:**
- Hiding a sidebar button does not remove the module; the page stays available if the user still has it
- Editor groups start closed so the user screen is not one long form
- Stays on beta until an explicit promote

**Next:**
- Continue 2.9 work on beta

---

### 2026-09-29 18:50:58 — Cursor
**Done:**
- Investigated Arrange showing for Dudi on Omega: the Arrange rule was already correct (super admin or admin role); Dudi's account simply had the admin role
- Changed Dudi's role from admin to manager; verified his dashboard modules and companies are unchanged and that the database now refuses his layout edits
- User confirmed Arrange is gone for Dudi

**Decisions:**
- Fixed by changing Dudi's role rather than the code — user chose to keep Avishai and roypupik as admins
- No code change or deploy needed; roles live in the database, so the fix applies to Omega and beta alike

**Next:**
- Optional: show each user's role on the Admin → Users page so admin roles are visible; continue 2.9 work on beta

---

### 2026-09-27 09:45:48 — Cursor
**Done:**
- Deliveries: added client / agent chart boxes under each company, each with the same yearly cartons and pallets charts (total, average, trend)
- Searchable picker for clients or agents with deliveries in the last 12 months; lists all of them (no cap), most cartons first, with a count
- Boxes saved per user account in a new table that only the owner can read or change; filtered monthly deliveries and a picker list added to the database, both within the user's access
- Sync now stores agent names from the rep893 reports; data reloaded
- Promoted beta v2.8 to Omega: merged beta into main, production deploy ready, set live version to 2.8
- Bumped beta work line to 2.9 and re-pointed the beta URL

**Decisions:**
- Boxes saved to the account, placed inside their company, same charts as the company box — recommended defaults applied when the question got no answer
- Add/remove hidden while previewing another user, since preview is read-only
- Picker shows every client instead of a top-12 list, per user request

**Next:**
- Tick Deliveries for the users who should see it; continue 2.9 work on beta

---

### 2026-09-25 14:17:36 — Cursor
**Done:**
- Added an Operations section to the sidebar with a Deliveries page as its first feature (opt-in module, super admins see it by default)
- Sync now loads the Pupik and Monkeytime rep893 reports (cartons and pallets lines) from the office data share on every hourly run; row counts and monthly totals verified against the files
- New database table and access-scoped monthly deliveries function (respects the user's companies, agents and module permission)
- Deliveries page shows per company a yearly cartons chart and a yearly pallets chart, each with total, average per month and a trend line
- Promoted beta v2.7 to Omega: merged beta into main, production deploy ready, set live version to 2.7
- Bumped beta work line to 2.8 and re-pointed the beta URL

**Decisions:**
- Monthly totals only, last 12 months, companies shown as separate blocks — per user answers and the never-combine rule
- Average and trend skip months before the data starts and exclude the current partial month, so an incomplete month does not drag them down
- Deliveries is its own module under a new Operations sidebar section so future operations features can sit alongside it

**Next:**
- Tick Deliveries for the users who should see it; continue 2.8 work on beta

---

### 2026-09-25 07:22:41 — Cursor
**Done:**
- Delivery notes popup now lists every MTD delivery note document; tapping one opens its lines (user confirmed it works)
- Promoted beta v2.6 to Omega: merged beta into main, production deploy ready, set live version to 2.6
- Bumped beta work line to 2.7 and pointed the friendly beta URL at the new deploy

**Decisions:**
- 720 export has no client names, so the client column is hidden unless real names appear
- Promote database and beta-bump steps done by hand because the GitHub Action still lacks secrets

**Next:**
- Start 2.7 work on beta when requested

---

### 2026-09-25 07:03:07 — Cursor
**Done:**
- Replaced the inline delivery notes dropdown with a shared popup on both Classic Oversight and the Sales Manager suite
- Added mobile bottom-sheet styling for the popup; confirmed it is not a problem on Android or iPhone since the app already uses the same overlay pattern
- Pushed to beta and pointed the friendly beta URL at the new deploy

**Decisions:**
- Button shows the delivery total so the figure is visible without opening the popup
- Popup title includes company and window so multi-company users know which data they are viewing

**Next:**
- User checks the popup on a phone; promote when approved

---

### 2026-09-25 06:51:01 — Cursor
**Done:**
- Wired delivery notes into Sales Manager suite Sales MTD cube (720 KPIs, top 10, stacked YoY bar) for any user with both Oversight grants
- Added shared oversite module gate so delivery requires Sales MTD on classic and suite
- Committed and pushed to beta; Vercel deploy ready; reassigned friendly beta alias to latest deploy

**Decisions:**
- Permission-driven only — no user-id or agent hardcoding; preview uses target user access row

**Next:**
- User verification on beta (e.g. users 55 and 57); promote when approved

---

### 2026-09-25 06:16:11 — Cursor
**Done:**
- Shipped beta v2.6 bundle: Stock route, classic Oversight company filter, Gold Pupik WMS, rep891 gold pipeline doc
- Pushed to `beta`; re-pointed pupik-sales-dashboard-beta.vercel.app when friendly alias lagged git-beta deploy
- Confirmed super-admin testing: features visible after alias fix (Stock vs Stock Alerts, Classic for company filter)

**Decisions:**
- Friendly beta domain must stay on latest `beta` deployment — git-beta URL can be ahead until alias is reassigned
- Company filter stays classic Oversight only for this release

**Next:**
- Continue beta testing; promote to Omega when approved

---

### 2026-09-24 14:35:32 — Cursor
**Done:**
- Promoted the current beta onto Omega and set the live version to 2.5
- Bumped the beta work line to 2.6

**Decisions:**
- A later “push” means beta into Omega, not only a beta-branch upload

**Next:**
- Waiting for the next request

---

### 2026-09-24 13:43:54 — Cursor
**Done:**
- Made the year graph vertical
- Gave the second company block in classic Oversight a light grey background
- Built Arrange on the live Oversight page for admin and super admin (move, size, color, hide, save)
- Added mouse resize of cards in width and height, and Undo for the last Arrange change
- Promoted beta v2.4 to Omega, set the live version to 2.4, and bumped the beta work line to 2.5

**Decisions:**
- Arrange saves the class on screen: super admin uses View-as first; an admin saves their own class
- Oversight is the only place to arrange; Classes keeps permissions only
- A class with no saved layout keeps today’s look until the first Save
- One mouse-resize gesture counts as one undo

**Next:**
- Waiting for the next request

---

### 2026-09-23 10:00:37 — Cursor
**Done:**
- Added a calendar-year sales graph from report 891 on Sales Agent and Sales Manager
- Made the graph a class feature that can be checked in or out
- Turned it on by default for Sales Agent and Sales Manager classes
- Preparing the beta upload

**Decisions:**
- Sum report 891 only — that export is already net when totaled, so 855 is not subtracted
- Class grant, not a per-user tile; it stays inside the suite and is not treated as a classic addon

**Next:**
- Confirm the beta deploy; uncheck the class feature if a class should not see the graph

---

### 2026-09-10 12:27:15 — Cursor
**Done:**
- Added open-orders segment and combined sum to Sales MTD bar on beta
- Reworked Orders Today: hide full report; agent click opens agent orders; order click shows details
- Built intercompany user link (admin config + top-bar switch) with server-side identity switch so data RPCs stay correct
- Fixed false Monkeytime open-orders missing alarm for agent-scoped users after switch
- Promoted beta v2.3 to production (omega); set DB active_version to 2.3; bumped beta work line to 2.4

**Decisions:**
- Intercompany is a switch between separate access rows, not a merge (avoids company×agent cross-product leak)
- Sales MTD headline stays invoices+deliveries; open orders are amber pipeline plus a second total
- Open-orders export health checks only run for company-wide access

**Next:**
- Add GitHub secrets for automated promote; optional follow-up on thin Monkeytime 721 source

---

### 2026-09-02 20:22:54 — Cursor
**Done:**
- Fixed truncated item names in items summary by resolving display names from filter index (sidebar source)
- Re-aliased beta custom domain to latest deploy when table still showed old bundle
- Promoted beta v2.2 to production (`main` @ `99529f6`); omega deploy READY
- Set Supabase `active_version` to 2.2 manually (promote GitHub Action failed — missing repo secrets)
- Bumped beta product line to 2.3 (`cc987b3`)

**Decisions:**
- Report table names use filter index as authoritative lookup over filtered report rows
- Promote workflow secrets deferred; manual DB sync used for v2.2 badge

**Next:**
- Add GitHub secrets for automated promote; smoke omega v2.2 production

---

### 2026-08-27 14:46:44 — Claude Code
**Done:**
- Rewrote Missed items BI on `main`: prior-Y habit, exclude current-month 891/721, stock-first, top 10 by prior cash
- Wired open-orders tag into Missed items cube; updated tests and design spec
- Committed `a3558fd` and deployed production (sales-dashboard-app-omega.vercel.app READY)
- Earlier in session: removed Excel workbook steps from DesktopDashboard Sales Dash P2 schedule

**Decisions:**
- Missed items aligned with Missed clients (exclude current month from habit; 891+721 = sold this month)
- Stock is first gate (skip OOS before habit aggregation), not last
- Landed on stable v2 `main` by explicit request (not beta)

**Next:**
- Smoke agent 24 Missed items on production; optional sync fix to beta

---

### 2026-08-23 19:08:57 — Cursor
**Done:**
- Shipped BI modules on beta: catalog tables, habit 3/4, Admin Modules tab, per-user BI grants, suite cubes Alone/Vs with BI badge
- Visibility: super-admin sees all active BI; View-as uses target grants

**Decisions:**
- BI only inside Sales Manager suite; class BI grants deferred
- Habit shared X/Y (default 3 of 4); Missed items skips missing/≤0 WMS stock

**Next:**
- Manual verify on beta; alias deploy if needed

---

### 2026-08-23 17:24:09 — Cursor
**Done:**
- Sales Manager Alone / Vs toggle (default Alone); Vs replaces All + agent windows with comparison cubes
- Vs first-ship: Sales MTD+Goal, Open debt, Receipts per company; design spec + HANDOFF updated

**Decisions:**
- Layout A: Vs replaces Alone windows (no stacking)
- Vs open-orders / returns / orders-7d deferred

**Next:**
- Verify Alone/Vs on beta as Sales Manager; keep promote off

---

### 2026-08-21 20:45:29 — Cursor
**Done:**
- Suite CORE RULE: companies never combined — company-first layout (company → All → agents → next company)
- KPIs/reports scoped to one company per block; design spec + HANDOFF updated

**Decisions:**
- Layout B: company outer, then All + agents under each
- Goals remain agent-level (not split by company)

**Next:**
- Verify multi-company Sales Manager on beta (e.g. kfir)

---

### 2026-08-21 20:36:50 — Cursor
**Done:**
- Header badge: beta shows product version + channel (`2.0 · beta`); production shows live DB `active_version` only
- Documented version vs channel model in HANDOFF and `appChannel.ts`

**Decisions:**
- Version = release line; beta = iteration channel for the next/in-progress version
- Do not flip DB `active_version` to relabel beta titles

**Next:**
- Continue beta 2.0 work; on promote set DB to 2.0 and bump beta product version

---

### 2026-08-20 20:27:13 — Cursor
**Done:**
- Shipped UI modules + Sales Manager suite on beta (merge `feature/ui-modules-sales-manager` → `beta` @ `1dab788`)
- DB: `app_ui_module` + `sales_agent_targets`; seeded Sales Manager class suite grant; goals ETL from Excel into hourly sync
- CORE RULE: Oversight route independent of sidebar Apply; suite KPIs use access companies/agents only
- Classes admin can grant oversight suite/addon (≤1 suite; no per-user suite override)
- Deployed and aliased https://pupik-sales-dashboard-beta.vercel.app

**Decisions:**
- kind is suite|addon (not widget); suite replaces classic Oversight; addons ignored while suite present
- Stay on beta only — do not promote to main / Phase 3 until explicit ask

**Next:**
- Manual verify suite as Sales Manager on beta; production stays classic

---

### 2026-08-05 13:59:25 — Cursor
**Done:**
- Diagnosed empty Orders Today despite fresh 722 pupik file: React reads Supabase; hourly Drive to Supabase sync had not yet loaded todays rows; ran targeted 722 sync so today appeared
- Gave multi-company Oversite / Orders MTD distinct accents (Pupik indigo, Monkeytime sky); pushed b6fbf32

**Decisions:**
- Accent styling applies only when 2+ companies are visible
- Recommended prevention for Orders Today lag: post-export 722-only sync (not implemented yet)

**Next:**
- Optional wire post-export 722 sync; optional Phase 2 cost/price server filter

---

### 2026-07-23 07:58:36 — Cursor
**Done:**
- Added Oversight stacked chart for orders cash over last 7 days under Orders Today; pushed a4a98b2
- Diagnosed missing 22 Jul bar: Supabase already had 722 pupik cash; brittle date string equality and orders-tag fallback for small agent scopes could wipe day charts
- Hardened: normalizeSalesDate on load; Orders Today/MTD/7-day chart use normalized dates; resolveOrdersTag prefers orders-* if any rows exist
- Chart now skips Fri/Sat (last 7 workdays) and labels days as dd/mm + Sun/Mon-style abbr; pushed 875e845

**Decisions:**
- Israel work week for this chart: exclude Friday and Saturday
- Prefer durable date normalization at load over chart-only fixes

**Next:**
- Hard-refresh live app and confirm 22 Jul workday bar matches Excel 722pupik

---

### 2026-06-21 19:02:20 — Cursor
**Done:**
- Open Debt Full Report: grouped tables per agent, agent filter with search, sort on every column
- Added collapsible agent sections (click header to expand/collapse)
- Added PDF export for full report and per-agent table; fixed pop-up blocked error by using hidden iframe print instead of new window
- Pushed to GitHub main: 10dc863, e62f792, 321fe8e; Vercel production auto-deploy confirmed READY

**Decisions:**
- PDF export uses browser print dialog (Save as PDF) — no jspdf dependency; Hebrew client names via RTL print HTML
- User declined implementing 722pupik always-refresh pipeline fix for now

**Next:**
- Hard refresh live app and confirm PDF export opens print dialog without pop-up block

---

### 2026-06-14 12:55:14 — Cursor
**Done:**
- Restyled Admin Add user and Edit access dialogs to match dashboard dark modal theme
- Deployed to main at e7051ef
- Researched where item costs and client price/profit appear in app and legacy HTML
- Wrote implementation plan for per-user toggles: show item cost and show client profit and price
- Confirmed phase one is UI hide only; server-filtered costRows and priceRows deferred to phase two

**Decisions:**
- Item cost gates rep907 purchase cost in Stock view columns, total cost KPI, and cost-based pie
- Client profit gates catalog Price now and calculated profit or margin when added later
- Cash revenue stays visible; deny-by-default for new users; super admin always sees all

**Next:**
- Run Supabase migration and implement plan starting with Edit Access checkboxes and Stock view gating

---

### 2026-06-11 19:04:48 — Cursor
**Done:**
- Pushed Sales MTD stacked bar and delivery notes dropdown to main at 0ed4eef
- User reported delivery note data zero after export and push — root cause was wrong 720 column mapping in export pipeline, not React
- Fixed export column layout and always-refresh 720 inject in parent Dashboard run_export.ps1 and ExportDashboardData.bas
- User re-ran export, push_to_github, and confirmed done

**Decisions:**
- Delivery MTD KPIs depend on date field in delivery720 export rows — UI filter is correct once data has YYYY-MM-DD dates
- Export always re-injects 720 from workbook sheets until embedded VBA is manually updated

**Next:**
- Browser verify stacked Sales MTD bar and delivery notes section on live Vercel app

---

### 2026-06-09 23:40:36 — Cursor
**Done:**
- Fixed Vercel Clients Items Breakdown freeze — pre-grouped client history and month indexes removed billions of row scans
- Added HTML fast path for large reports (15+ clients, items breakdown, months) matching legacy single-pass innerHTML strategy
- Reduced build time from ~2.5 minutes to ~9 seconds by eliminating per-batch React re-renders and repeated filter attachment
- Restored SKU and Item Name column IN/OUT filters on HTML client tables
- Fixed Expand All — synced global collapse state with DOM after build; stable filter deps prevent accidental HTML rebuild
- Verified on Vercel: clickable report, filters, minimize all, expand all for 384 clients
- Committed and pushed to main through 8b0f252

**Decisions:**
- Large client items reports use legacy-style HTML build plus one DOM insert, not per-client React tables
- Column filters attach once after full report HTML is in the DOM
- Default collapsed on large reports; globalCollapsed set true after build so Expand All button state matches sections

**Next:**
- User choice: Export All sanity check, other report modes, or office PC data push

---

### 2026-06-09 09:44:12 — Cursor
**Done:**
- Fixed year buttons to select or deselect all months for 2025 and 2026 with Clear in months filter
- Fixed Apply and Render resetting client and item selections to all
- Fixed Clear on client, category, and item filter lists using list epoch init so cleared state sticks; empty selection shows no report rows
- Single-company Oversite layout: inner section cards in three-column grid like legacy Pupik dashboard
- Oversite nav button clears applied sales report and shows Oversite home again for limited users
- Committed and pushed three deploys to main ending at eb344ae

**Decisions:**
- List init keyed by epoch on view or category change, not on user Clear
- Empty filter selection means no rows, matching legacy dashboard behavior
- showOversiteDashboard clears applied and rendering state without wiping sidebar filter choices

**Next:**
- Office PC: re-import VBA, run macro, push_to_github for live Monkeytime open orders and debt dates

---

### 2026-06-09 00:28:55 — Cursor
**Done:**
- Removed company names from dashboard header subtitle
- Oversite subheader shows file update hour from export generated timestamp plus month label
- Fixed open debt month columns showing Excel serial numbers; filtered debt header rows; open date from dashboardmeta B1 wired through export and UI
- Fixed Orders MTD using local date instead of UTC; legacy fallback when 722 rows mis-tagged as openorders
- Stock alerts: SKU before item name, client last-buy qty and SKU, velocity drop SKU and Base/Mo tooltip, Avg Days tooltip
- Updated VBA export and import macro for debt dates, debtLastUpdate, and 721mt sheet lookup; push script post-processes missing openorders-mt and debtLastUpdate
- Committed and pushed 57cf6a4 to main for Vercel deploy

**Decisions:**
- App-side debt month label fix as fallback until next Excel export; VBA formats headers at source going forward
- push_to_github injects 721mt from workbook or network source when VBA export omits them

**Next:**
- Re-import VBA on office PC and run macro plus push_to_github to populate Monkeytime open orders in live data

---

### 2026-06-08 17:46:28 — Cursor
**Done:**
- Fixed false Monkeytime 721 health banner for users without MT in scope
- Pushed fresh data_loader.js so Oversite Monkeytime 722 shows real numbers
- Added Apply & Render loading spinner on button plus main-area overlay while report builds
- Built Hebrew/English i18n with RTL layout, header toggle, and admin per-user language
- Pushed commits 929f294 and 18a4ce2 to main; user applied add_user_locale.sql in Supabase

**Decisions:**
- Lightweight custom i18n (no react-i18next); locale stored on dashboard_user_access with localStorage fallback
- Data-health checks gated by user company access list

**Next:**
- Populate 721mt in Excel export for Monkeytime open orders on Oversite

---

### 2026-06-08 07:54:24 — Cursor
**Done:**
- Set up dual-target shared package inside sales-dashboard-app so Vercel and legacy HTML share one source of sales logic
- Wired legacy group and pupik dashboards to dashboard-shared.js for sort and column filters
- Updated push script to build shared bundle and include it in GitHub Pages deploy
- Added dual-target protocol doc and Cursor rule
- Committed and pushed to main; Vercel deploy triggered

**Decisions:**
- Shared package lives in the React repo (not parent Dashboard folder) so Vercel builds succeed
- React keeps thin re-exports; legacy delegates to window.DashboardShared

**Next:**
- Run push_to_github.ps1 to publish legacy dashboards with the shared bundle

---

### 2026-06-08 07:38:55 — Cursor
**Done:**
- Implemented column inline filters on SKU, Item Name, and Price headers — legacy DOM attach pattern with IN/OUT toggle, ampersand AND terms, and tfoot totals from visible rows
- Wired filters via sales-report DOM setup alongside sticky headers
- User verified filters on item tables

**Decisions:**
- DOM-based filter attach (not React state) to match sort/sticky pattern and avoid re-render wiping filters

**Next:**
- User picks next priority — deploy, placeholder modules, or further polish

---

### 2026-06-08 06:38:49 — Cursor
**Done:**
- Fixed Apply & Render — aligned canApply with legacy rules, auto-fill selections on apply, navigate to Sales page, removed stale context memoization
- Implemented pie charts — status bar and per-table Chart buttons, doughnut/bar modal, CSV export
- Fixed chart modal blank screen — registered Chart.js controllers, portaled modal to document body
- Implemented sticky headers for monthly dual-month and stock tables — legacy fixed clone pattern; user verified on Months + Items breakdown
- Build passes after all changes

**Decisions:**
- Apply uses flushSync to init client/category/item selections before setting applied flag
- Chart modal renders via portal to avoid clipping and z-index issues
- Sticky headers hook runs inside sales-report after tables mount, with document capture scroll and IntersectionObserver

**Next:**
- Column inline filters in table headers

---

### 2026-06-07 19:26:23 — Cursor
**Done:**
- Fixed column sorting — replaced React state sort with legacy DOM sort (delegated click on sortable headers inside sales report)
- Sorting verified by user on Clients Items breakdown and related tables
- Build passes after sort refactor

**Decisions:**
- Use legacy DOM sortTable pattern instead of React row reordering — avoids re-render resetting order and matches original dashboard behavior

**Next:**
- Pie charts, sticky monthly headers, or column inline filters per user priority

---
