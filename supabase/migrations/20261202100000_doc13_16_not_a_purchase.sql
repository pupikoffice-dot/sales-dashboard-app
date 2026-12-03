-- Document types 13 (price credit) and 16 (chain commission credit) are cash only (owner, 2026-12-02).
-- They have qty 0 (20261201190000 / 20261201191000), so they must never count as a purchase event:
--   * "last bought" and "months bought" on the Item card (top clients, stopped clients, card header)
--   * the "last" date in the client search, chain search and chain store list
--   * the "deals per range" document counts
-- Same method as 20261128100000: patch the live definitions in place; fails loudly if the text moved.

create or replace function pg_temp.patch_fn(p_name text, p_from text, p_to text)
returns void language plpgsql as $$
declare def text; newdef text; oid_ oid;
begin
  select p.oid into oid_ from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_name;
  if oid_ is null then raise exception 'function % not found', p_name; end if;
  def := pg_get_functiondef(oid_);
  newdef := replace(def, p_from, p_to);
  if newdef = def then raise exception '%: text not found: %', p_name, p_from; end if;
  execute newdef;
end $$;

-- Item card
select pg_temp.patch_fn('get_item_card',
  'count(distinct ym) as months_bought, max(last_date) as last_date',
  'count(distinct ym) filter (where qty_sold > 0) as months_bought, max(last_date) filter (where qty_sold > 0) as last_date');
select pg_temp.patch_fn('get_item_card',
  'count(distinct ym) filter (where ym between cur - 14 and cur - 3) as months_bought, max(last_date) as last_date',
  'count(distinct ym) filter (where ym between cur - 14 and cur - 3 and qty_sold > 0) as months_bought, max(last_date) filter (where qty_sold > 0) as last_date');
select pg_temp.patch_fn('get_item_card',
  'having count(distinct ym) filter (where ym between cur - 14 and cur - 3) >= 3',
  'having count(distinct ym) filter (where ym between cur - 14 and cur - 3 and qty_sold > 0) >= 3');
select pg_temp.patch_fn('get_item_card',
  '''last'', (select max(last_date) from f),',
  '''last'', (select max(last_date) filter (where qty_sold > 0) from f),');

-- Searches and chain store list: "last" date
select pg_temp.patch_fn('search_purchase_clients', 'max(f.last_date) as last_date', 'max(f.last_date) filter (where f.qty_sold > 0) as last_date');
select pg_temp.patch_fn('search_purchase_chains',  'max(f.last_date) as last_date', 'max(f.last_date) filter (where f.qty_sold > 0) as last_date');
select pg_temp.patch_fn('get_chain_stores',        'max(f.last_date) as last_date', 'max(f.last_date) filter (where f.qty_sold > 0) as last_date');

-- Deals per range: credit documents 13 and 16 are not deals
select pg_temp.patch_fn('deals_docs',
  'and s.doc_type between ''11'' and ''19'' and s.doc_num is not null',
  'and s.doc_type between ''11'' and ''19'' and s.doc_type not in (''13'', ''16'') and s.doc_num is not null');
select pg_temp.patch_fn('deals_docs_for_clients',
  'and s.doc_type between ''11'' and ''19'' and s.doc_num is not null',
  'and s.doc_type between ''11'' and ''19'' and s.doc_type not in (''13'', ''16'') and s.doc_num is not null');
