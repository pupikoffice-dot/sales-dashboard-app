-- Faster first download of the sales dashboard.
-- get_dashboard_sales_boundaries_y walked the whole primary-key index (945k rows) to find
-- this year and last year's page starts: 2.6 s. With (year, id) it reads only those years
-- and sorts them: 0.66 s (measured on BETA, 2026-11-27). Same results, no behaviour change.
-- On production run this index outside a transaction with CONCURRENTLY, or in a quiet
-- moment: it takes a short write lock on sales_lines while it builds.
create index if not exists sales_lines_year_id_idx on public.sales_lines (year, id);

-- The sort of ~310k ids spilled to disk with the default work memory.
alter function public.get_dashboard_sales_boundaries_y(integer, integer[]) set work_mem = '32MB';
