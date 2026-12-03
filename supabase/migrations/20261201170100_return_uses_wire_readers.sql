-- "Uses of returns": point every reader that shows returns separately at its own place (see 20261201170000_return_uses_core).
-- Each change is the smallest possible one, applied to the CURRENT definition of the function (so edits made by other
-- migrations are kept):
--   * cards / yearly pages / order engine read  pf_for_use('<place>', company)  instead of  purchase_facts
--   * the two lists that decide line by line (returns list, client item sales) call  return_line_counts(...)
-- With no saved setting every one of them returns exactly what it returned before.
do $wire$
declare
  fn regprocedure;
  d  text;
  nd text;
  r  record;
  chain_or_client constant text := $e$case when p_client_id like 'chain:%' then 'chain_card' else 'client_card' end$e$;
begin
  -- readers of purchase_facts: swap the table for the per-place view of it
  for r in
    select * from (values
      ('public.get_client_card(text,text,uuid)',         chain_or_client),
      ('public.get_client_vs_last_year(text,text,uuid)', chain_or_client),
      ('public.get_client_same_period(text,text,uuid)',  chain_or_client),
      ('public.get_item_card(text,text,uuid)',           $e$'item_card'$e$),
      ('public.get_item_vs_last_year(text,text,uuid)',   $e$'item_card'$e$),
      ('public.get_yearly_overview(text,uuid)',          $e$'yearly_overview'$e$),
      ('public.get_yearly_detail(text,integer,uuid)',    $e$'yearly_detail'$e$),
      ('public.order_engine(text,date,boolean)',         $e$'order_reco'$e$)
    ) v(f, use_expr)
  loop
    fn := r.f::regprocedure;
    d := pg_get_functiondef(fn);
    if d like '%pf_for_use(%' then continue; end if;
    nd := regexp_replace(d, 'from purchase_facts (f)\M', 'from pf_for_use(' || replace(r.use_expr, '\', '\\') || ', p_company) \1', 'g');
    if nd = d then raise exception 'wire: no purchase_facts reader found in %', r.f; end if;
    execute nd;
  end loop;

  -- line-by-line readers: replace the "an un-counted reason is attached" test
  for r in
    select * from (values
      ('public.get_returns_detail(text,text,text,uuid)', 'r3',
         $e$case when p_client_id is null then 'item_card' when p_client_id like 'chain:%' then 'chain_card' else 'client_card' end$e$),
      ('public.get_client_item_sales(text,text,text,date,date,uuid)', 'r2', chain_or_client)
    ) v(f, al, use_expr)
  loop
    fn := r.f::regprocedure;
    d := pg_get_functiondef(fn);
    if d like '%return_line_counts(%' then continue; end if;
    nd := regexp_replace(d,
      'not exists \(\s*select 1 from sales_lines ' || r.al || '\s+join return_reason_rules u .*?round\(abs\(' || r.al || '\.qty\), 2\) = round\(abs\(s\.qty\), 2\)\)',
      'return_line_counts(p_company, ' || replace(r.use_expr, '\', '\\') || ', s.client_id, s.item_sku, s.line_date, s.qty)');
    if nd = d then raise exception 'wire: return test not found in %', r.f; end if;
    execute nd;
  end loop;
end
$wire$;
