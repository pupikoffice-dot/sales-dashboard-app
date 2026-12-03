-- A return reason applies to the WHOLE DOCUMENT (owner decision, 2026-12-01).
-- Report 897/855 lists only some lines of a cancelled return invoice, but prints the document number on every row (loader now
-- stores it in sales_lines.doc_num). Reason of a document-14 credit line:
--   1. the line match as before (same client, item, date, quantity), else
--   2. the reason of its DOCUMENT: the 855 rows with the same company + client + doc_num, when they carry exactly ONE distinct
--      reason code; with several codes the unmatched lines stay "no reason" (as before).
-- Until the 855 rows have a doc_num (before the reload) step 2 finds nothing, so every number is exactly as before.
-- Used by refresh_purchase_facts (global rule), purchase_return_lines / pf_for_use (per-place checkboxes) and the line lists.

-- One row per document-14 credit line of the sales files: its reason code (null = none) and whether the global rule says
-- "not a return" for it.
create or replace function public.credit_line_reasons(p_company text)
returns table (id bigint, code text, excl boolean)
language sql
stable
as $function$
  with rr as (
    select r.client_id, r.item_sku, r.line_date, round(abs(r.qty), 2) as q, r.doc_num, r.return_reason_code as code,
           (u.code is not null and not u.counts_as_return) as ex
      from sales_lines r
      left join return_reason_rules u on u.company = r.company and u.code = r.return_reason_code
     where r.company = p_company and r.line_source = '855'
  ),
  by_line as (   -- a reason marked "not a return" wins when several match, otherwise the highest code
    select client_id, item_sku, line_date, q, coalesce(min(code) filter (where ex), max(code)) as code
      from rr group by client_id, item_sku, line_date, q
  ),
  by_doc as (
    select client_id, doc_num, min(code) as code
      from rr where doc_num is not null and code is not null
     group by client_id, doc_num having count(distinct code) = 1
  ),
  c as (
    select l.id, coalesce(bl.code, bd.code) as code
      from sales_lines l
      left join by_line bl on bl.client_id = l.client_id and bl.item_sku = l.item_sku and bl.line_date = l.line_date
                          and bl.q = round(abs(l.qty), 2)
      left join by_doc bd on bd.client_id = l.client_id and bd.doc_num = l.doc_num and l.doc_num is not null
     where l.company = p_company and l.client_id is not null and l.item_sku is not null
       and l.line_source like 'rep891%' and l.doc_type = '14' and l.cash < 0
  )
  select c.id, c.code, coalesce(not u.counts_as_return, false)
    from c left join return_reason_rules u on u.company = p_company and u.code = c.code;
$function$;
revoke all on function public.credit_line_reasons(text) from public, anon, authenticated;

-- Global rule: purchase_facts counts a credit line as returned unless its reason is marked "not a return".
do $patch$
declare d text; nd text;
begin
  d := pg_get_functiondef('public.refresh_purchase_facts(text)'::regprocedure);
  if d like '%credit_line_reasons%' then return; end if;
  nd := regexp_replace(d, 'left join \(\s*select distinct r\.client_id.*?and l\.cash < 0\s*\n',
                       E'left join credit_line_reasons(p_company) x on x.id = l.id and x.excl\n');
  nd := replace(nd, 'and x.client_id is null then', 'and x.id is null then');
  if nd = d or nd not like '%x.id is null%' then raise exception 'refresh_purchase_facts: pattern not found'; end if;
  execute nd;
end
$patch$;

-- Per-place layer: same reason resolution.
create or replace function public.refresh_return_lines(p_company text)
returns integer
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $function$
declare n integer;
begin
  delete from purchase_return_lines where company = p_company;
  insert into purchase_return_lines (company, client_id, item_sku, year, month, reason_code, qty_returned, cash_returned, in_default)
  select p_company, l.client_id, l.item_sku, l.year, l.month, coalesce(cr.code, ''),
         sum(abs(l.qty)), sum(abs(l.cash)), not coalesce(cr.excl, false)
    from sales_lines l
    join credit_line_reasons(p_company) cr on cr.id = l.id
   group by l.client_id, l.item_sku, l.year, l.month, coalesce(cr.code, ''), not coalesce(cr.excl, false);
  get diagnostics n = row_count;
  return n;
end;
$function$;
revoke all on function public.refresh_return_lines(text) from public, anon, authenticated;

-- One credit line as one place sees it (true = counts as a return there); now also knows the document.
create or replace function public.return_line_counts(p_company text, p_use text, p_client text, p_sku text, p_date date, p_qty numeric, p_doc text default null)
returns boolean
language sql
stable
as $function$
  with m as (
    select coalesce(
      (select coalesce(min(r.return_reason_code) filter (where u.code is not null and not u.counts_as_return), max(r.return_reason_code))
         from sales_lines r
         left join return_reason_rules u on u.company = r.company and u.code = r.return_reason_code
        where r.company = p_company and r.line_source = '855'
          and r.client_id = p_client and r.item_sku = p_sku and r.line_date = p_date
          and round(abs(r.qty), 2) = round(abs(p_qty), 2)),
      (select min(d.return_reason_code)
         from sales_lines d
        where p_doc is not null and d.company = p_company and d.line_source = '855'
          and d.client_id = p_client and d.doc_num = p_doc and d.return_reason_code is not null
       having count(distinct d.return_reason_code) = 1),
      '') as code
  )
  select coalesce(
    (select s.counts from return_use_settings s, m where s.company = p_company and s.use_id = p_use and s.reason_code = m.code),
    (select coalesce(u.counts_as_return, true) from m left join return_reason_rules u on u.company = p_company and u.code = m.code),
    true);
$function$;
revoke all on function public.return_line_counts(text, text, text, text, date, numeric, text) from public, anon, authenticated;

-- The two line lists pass the document number too, then the old 6-argument version goes away.
do $wire$
declare r record; d text; nd text;
begin
  for r in select * from (values ('public.get_returns_detail(text,text,text,uuid)'), ('public.get_client_item_sales(text,text,text,date,date,uuid)')) v(f) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if d like '%s.qty, s.doc_num)%' then continue; end if;
    nd := regexp_replace(d, '(return_line_counts\(p_company, .*?, s\.client_id, s\.item_sku, s\.line_date, s\.qty)\)', '\1, s.doc_num)');
    if nd = d then raise exception 'return_line_counts call not found in %', r.f; end if;
    execute nd;
  end loop;
end
$wire$;
drop function if exists public.return_line_counts(text, text, text, text, date, numeric);
