-- Category rules, step 2: cc_targets, the single owner of the rule table (spec: dashboard-category-rules).
-- Evaluation, screen, inquiry file, morning mail and the parity check all read it.

create or replace function public.cc_is_exempt(p_co text, p_sku text, p_report text)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select exists (
      select 1 from item_category_exemptions e
      where e.company = p_co and e.removed_at is null and e.report in (p_report, 'both')
        and case e.match
              when 'item' then upper(btrim(p_sku)) = upper(btrim(e.value))
              else upper(split_part(btrim(p_sku), '-', 1)) = upper(btrim(e.value))
            end)
    or exists (select 1 from item_category_marks m
               where m.company = p_co and m.sku = p_sku and m.kind = 'exempt' and m.cleared_at is null);
$function$;
revoke all on function public.cc_is_exempt(text, text, text) from public, anon, authenticated;

-- The one owner of the monkeytime rule table. Empty for a company without a settings row.
-- bucket: update (enter this category) | proposal (on 91, suggest the earlier one) | inquiry (unknown, ask) | remove (no stock)
create or replace function public.cc_targets(p_co text)
 returns table(sku text, name text, qty numeric, cur_category text, bucket text, target_code text, target_name text, source text, old_category text)
 language sql
 stable
 security definer
 set search_path to 'public'
 set statement_timeout to '60s'
as $function$
  with s as (select * from item_category_settings where company = p_co),
  low as (select cc_low_names(p_co) as names),
  latest as (select max(synced_at) as m from item_catalog where company = p_co),
  cat as (
    select c.sku, coalesce(max(nullif(nullif(btrim(c.tablet_cat), ''), '--')), '') as cat
    from item_catalog c, latest
    where c.company = p_co and c.synced_at >= latest.m - interval '2 hours'
    group by c.sku
  ),
  stock as (
    select i.sku, sum(i.qty_on_hand) as qty, max(i.name) as inv_name
    from inventory i where i.company = p_co and btrim(i.sku) <> 'סך הכל'
    group by i.sku
  ),
  items as (
    select coalesce(st.sku, c.sku) as sku, coalesce(st.qty, 0) as qty, coalesce(c.cat, '') as cat, st.inv_name
    from stock st full join cat c on c.sku = st.sku
  ),
  codename as (  -- a number's current name
    select distinct on (code) code, name from item_category_numbers where company = p_co order by code, last_seen_at desc, name
  ),
  namecode as (  -- names that belong to exactly one number
    select name, min(code) as code from item_category_numbers where company = p_co group by name having count(distinct code) = 1
  ),
  t as (
    select i.sku, i.qty, i.cat, i.inv_name, a.code as a_code, h.keep_category,
           case when h.keep_category is not null then coalesce(h.keep_code, nc.code) end as h_code,
           i.cat = any(low.names) as is_low
    from items i
    cross join low
    left join item_category_last h on h.company = p_co and h.sku = i.sku
    left join namecode nc on nc.name = h.keep_category
    left join item_category_answers a on a.company = p_co and a.sku = i.sku and a.retired_at is null
  ),
  r as (
    select t.*, s.low_stock_code,
      case
        when t.qty > 0 and t.cat = '' then
          case when cc_is_exempt(p_co, t.sku, 'add') then null
               when t.qty < s.low_stock_limit then 'update'
               when coalesce(t.a_code, t.h_code) is not null then 'update'
               else 'inquiry' end
        -- on the low-stock category and restocked: suggest the earlier one, or ask when there is none
        when t.qty >= s.low_stock_limit and t.is_low then
          case when cc_is_exempt(p_co, t.sku, 'add') then null
               when coalesce(t.a_code, t.h_code) is null then 'inquiry'
               when coalesce(t.a_code, t.h_code) <> s.low_stock_code then 'proposal' end
        when t.qty <= 0 and t.cat <> '' then
          case when t.cat = any(s.never_remove) then null
               when exists (select 1 from item_category_marks m where m.company = p_co and m.sku = t.sku and m.kind = 'presale' and m.cleared_at is null) then null
               when cc_is_exempt(p_co, t.sku, 'remove') then null
               else 'remove' end
      end as bucket,
      t.cat = '' and t.qty < s.low_stock_limit as is_low_stock
    from t cross join s
  ),
  f as (
    select r.*,
      case when r.bucket = 'update' and r.is_low_stock then r.low_stock_code
           when r.bucket in ('update', 'proposal') then coalesce(r.a_code, r.h_code) end as code,
      case when r.bucket = 'remove' then 'no_stock'
           when r.bucket = 'update' and r.is_low_stock then 'low_stock'
           when r.bucket in ('update', 'proposal') then case when r.a_code is not null then 'answer' else 'history' end end as src
    from r where r.bucket is not null
  )
  select f.sku, coalesce(nullif(p.name, ''), f.inv_name, ''), f.qty, f.cat, f.bucket, f.code, cn.name, f.src, f.keep_category
  from f
  left join codename cn on cn.code = f.code
  left join item_pricing p on p.company = p_co and p.sku = f.sku;
$function$;
revoke all on function public.cc_targets(text) from public, anon, authenticated;
grant execute on function public.cc_targets(text) to service_role;
