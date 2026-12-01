# Performance and data-flow audit — 2026-11-27 (read-only)

Stats window: 2026-11-22 12:47 to 2026-11-27 15:37 UTC (5 days). Measured on the production database (pg_stat_statements, since its last reset) and in the code on `beta`. Nothing was changed.

## What is slow, ranked by database time used

| # | What | Calls | Average | Total DB time | Cause / fix idea |
|---|------|-------|---------|---------------|------------------|
| 1 | `get_dashboard_sales_range_y` (main sales dashboard download, in chunks) | 1,414 | 1.4 s | 33 min | The whole sales history is downloaded in many slices on every full load. Fix: send only what the page shows first, cache each slice by its fingerprint (the browser already caches years; add a server-side summary for the first screen). |
| 2 | `get_order_recommendation` | 30 | 28 s (max 48 s) | 14 min | Old numbers, before the nightly precompute; now about 10 s on BETA. Keep watching; production should be re-measured. |
| 3 | `data_health_latest` + `data_health_content` | 246 + 246 | 3.2 s + 2.8 s | 25 min in 5 days | CORRECTION: these are called only by the 30-minute background check (not by browsers; the page polls a small table and a 8 ms notices call). About 5 minutes of background time a day: not worth changing. Removed from the fix list. |
| 4 | `get_dashboard_sales_years`, `get_dashboard_aux`, `get_dashboard_sales_boundaries_y` | ~280 each | 1.4–1.6 s | 20 min | Same load path as #1; cacheable together. |
| 5 | `get_monthly_margin` | 140 | 2.8 s | 6.5 min | Candidate for the same nightly precompute pattern as the order engine. |
| 6 | `get_import_cover` | 6 | 12.7 s | 1.3 min | Shares the order-engine calculation; apply the same precompute. |
| 7 | `get_deals_per_range` | 3 | 7.9 s | — | New; fine for now, watch. |
| 8 | Sync uploads: `sales_lines` inserts | 162,641 | 27 ms | 73 min | Rows go up in very small batches; larger batches would cut sync time and database load a lot. Lives in the sync code on smartpupik (edit BETA, promote). |
| 9 | Sync deletes: `delete_sales_rows_batch` | 25,600 | 31–53 ms | 18 min | Same: batch size. |

## Database health
- 1.28 GB total; `sales_lines` 491 MB, `purchase_facts` 259 MB, `stock_daily` 250 MB. Size is fine for the plan, but `sales_lines` is scanned sequentially 150 times (145 M rows read) and has 132k dead rows (autovacuum is running).
- `user_profiles`: 1.4 million sequential scans on a 12-row table. 17 functions and 17 security policies still refer to it (old mobile/admin app model). Cheap per call but a sign that old and new permission models are mixed. Clean up when the agent is rebuilt.
- 71 indexes never used (1.8 MB, harmless but noise). No leftover `zz_` tables on production (two remain on BETA: `zz_order_compare_before/after`, safe to drop).
- 144 functions in `public`; heavy reports are still computed on demand (items 1, 3, 5, 6 above).

## Website (browser side)
- Main script bundle is 1,076 KB (not split further); the spreadsheet library is a separate 420 KB lazy file (good). Pages are lazy-loaded already.
- The shared data cache (`queryClient`) uses library defaults: no default freshness time, so any query without its own `staleTime` refetches on every focus and mount. Most important queries set it (70 places), but a default would protect the rest.
- Dashboard data is already cached on the device between visits (good).

## Old chat agent (for the AI step)
- It lives in the old mobile/admin apps, not in the Management Dashboard. `supabase/functions/chat` (828 lines) uses the server's full-access key and decides what the user may see in its own code, using the old role names (agent, manager, admin). It knows nothing of the dashboard's grants: page permissions, hidden costs, classes, brand rules, chains.
- It fills the AI prompt with raw rows (invoices, debt) for one client; no tools, no queries by the model.
- It already supports Gemini, Claude and an OpenAI-style call (DeepSeek can use the OpenAI-style one).
- Usage: 52 questions in total, none in the last 30 days (last 2026-10-13).
- Verdict: rebuild on the dashboard's own permission-checked database functions; reuse only the provider switch and the monthly limit idea.

## Proposed order of fixes (BETA first, production only on approval)
1. (Dropped: data-health is a background job, see row 3.)
2. Dashboard first-load: measure the real wait a user sees, then cache the summary calls (#1, #4).
3. Monthly margin and import cover: precompute like the order engine.
4. Default freshness time in the data cache.
5. Sync batch sizes (needs the smartpupik promote flow).
6. Clean-ups: unused indexes, old tables, `user_profiles` references.

## Fix log (BETA only, nothing released)
- **2026-11-27 Fix 2, part 1 (BETA):** migration `20261128120000_dashboard_load_speed.sql` adds index `sales_lines_year_id_idx (year, id)` and gives the page-boundaries function more sort memory: that step went from 2.6 s to 0.66 s in SQL and 4.6 s to 1.2 s in the browser. Code: the list of older years now loads after the main download instead of competing with it (`useDashboardData.ts`). Type check clean, 432 tests pass; deployed to BETA.
- **Result:** a fresh full download still takes about 16–17 s in the browser (device cache shows the last copy at once, marked "Updating…"). The database is the limit: 13 page calls of 25,000 rows (0.6 s each alone, about 3.6 s when run three at a time) share the server with `get_dashboard_aux` (1.5 s) and four `get_monthly_margin` calls (two of them 4.4 s) that the Oversight page starts at the same time.
- **Next levers:** (1) precompute monthly margin nightly like the order engine, (2) skip the full download when nothing has changed since the last sync (needs a decision on how fresh the numbers must be), (3) check the database compute size.
- Not done on production: the index needs a quiet moment or CONCURRENTLY (brief write lock on sales_lines while it builds).

- **2026-11-27 Fix 3 (BETA):** monthly margin is now computed once a night (migration `20261128130000_monthly_margin_nightly.sql`: store + runs tables, `refresh_monthly_margin`, job 02:30 UTC; `get_monthly_margin` keeps its permissions and shape and falls back to the live calculation if a night is missed). Stored rows equal the live calculation exactly (197 of 197 rows); the call dropped from 1,490 ms to 10 ms in SQL and from up to 4.4 s to about 0.29 s in the browser. Cost: an import or current cost changed during the day shows from the next night.
- **2026-11-27 Fix 2, part 2 (BETA):** skip the full download when nothing it reads has changed (migration `20261128140000_dashboard_data_version.sql`, `savedCopy.ts`, `useDashboardData.ts`). The database returns a cheap token (5 ms) built from the write counters of the nine tables the download reads, the user's own access row and the text of the `get_dashboard_*` functions. The page saves the token with each download and reuses the saved copy only if the token is unchanged, the copy covers the same years and is under 6 hours old. The Refresh button always downloads. Verified in the browser: first open downloads (13 s), second open makes none of the 13+ calls and shows the same 311,646 rows; Refresh downloads again. 441 tests pass.
- **What limits the gain:** orders, debt and receipts are rewritten about hourly, so the token legitimately moves each hour; the skip helps repeat opens within the same hour. Splitting the download so the slow-changing history is cached separately from the hourly parts is the next lever (a larger change).
- **Before production:** apply migrations `20261128120000`, `20261128130000`, `20261128140000` to production first (the first needs a quiet moment or CONCURRENTLY), then merge the code. Without the version function the page simply downloads as before.

- **2026-11-27 Fix 4 (BETA):** default freshness of 30 s for queries that set none (`queryClient.ts`). Only 18 queries lacked their own (admin editors and data-health lists), so the gain is small; edits still refresh at once because mutations invalidate.
- **2026-11-27 Fix 5 (BETA sync folder, not promoted):** `UPSERT_BATCH_SIZE` 500 to 2000 in `beta/sync/sync_to_supabase.py` (about 4x fewer requests per load; the database spends only ~27 ms per 500-row insert, so most time was network round trips). 123 sync tests pass. Not run against live data yet. Deletes left as they are: ~31-53 ms per call, 10,000 rows per call, no evidence of gain. Needs Promote then Apply by the owner; compare the next sync's duration in the log.
- **2026-11-27 Fix 6 (no change):** unused indexes on production total under 1 MB (largest 176 kB) and were measured over only 5 days, so dropping saves nothing worth the risk. `zz_order_compare_before/after` on BETA are 1.3 MB: harmless, drop on owner approval. The 17 functions and 17 policies that still use `user_profiles` are cleaned up together with the agent rebuild.
