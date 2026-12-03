-- Return-reason catalogue: every return-document reason (number + name) as it appears in ERP report 897/855
-- (columns P = number, Q = text), one list per company. Only Pupik's export has the reason columns; mt/grow/gold have no rows.
-- Filled by (1) the seed below (the codes in rep897pupik.xls on 2026-12-01, names exactly as the ERP prints them)
-- and (2) refresh_return_reason_catalog(), which the sync calls after it loads the 855 lines and which adds any new code.
-- It never edits or removes a row's name, and never touches return_reason_rules (counts_as_return stays the owner's setting).

create table if not exists public.return_reason_catalog (
  company    text not null,
  code       text not null,
  name       text not null,
  first_seen date not null default current_date,
  last_seen  date not null default current_date,
  source     text not null default 'data',   -- 'erp-file' = seeded from the ERP file, 'data' = found in sales_lines
  primary key (company, code)
);
alter table public.return_reason_catalog enable row level security;
drop policy if exists return_reason_catalog_read on public.return_reason_catalog;
create policy return_reason_catalog_read on public.return_reason_catalog for select to authenticated using (is_admin_or_above());
revoke all on public.return_reason_catalog from public, anon, authenticated;
grant select on public.return_reason_catalog to authenticated;

-- Seed: codes in the current ERP file.
insert into public.return_reason_catalog (company, code, name, first_seen, last_seen, source)
select v.company, v.code, v.name,
  coalesce((select min(l.line_date) from sales_lines l where l.company = v.company and l.line_source = '855' and l.return_reason_code = v.code), current_date),
  current_date, 'erp-file'
from (values
    ('pupik', '1', 'מוצרים פגומים'),
    ('pupik', '5', 'לא נמכר - החזרה גורפ'),
    ('pupik', '6', 'לא נמכר - אין דרישה'),
    ('pupik', '8', 'לא סופק - לקוח לא מע'),
    ('pupik', '10', 'יזמת מנהל - מינוף הז'),
    ('pupik', '11', 'יזמת מנהל - סגירת חנ'),
    ('pupik', '20', 'חוסר באספקה'),
    ('pupik', '21', 'סופק מוצר שגוי-מחסן'),
    ('pupik', '22', 'סופק מוצר פגום-מחסן'),
    ('pupik', '23', 'אובדן משלוח חברת שלי'),
    ('pupik', '24', 'סופק מוצר שגוי-סוכן'),
    ('pupik', '25', 'ביטול מסמך בשל שגיאה'),
    ('pupik', '26', 'איבוד סחורה חברת שלי'),
    ('pupik', '27', 'מוצר שלא ניתן לתיקון'),
    ('pupik', '32', 'הפרשי מחיר'),
    ('pupik', '100', 'שיווק'),
    ('pupik', '999', 'כללי')
) as v(company, code, name)
on conflict (company, code) do nothing;

-- Adds codes found in the loaded 855 lines that the catalogue does not know yet; refreshes last_seen. Returns how many were added.
create or replace function public.refresh_return_reason_catalog()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n integer;
begin
  with seen as (
    select company, return_reason_code as code,
           (array_agg(return_reason order by line_date desc) filter (where return_reason is not null))[1] as name,
           min(line_date) as first_seen, max(line_date) as last_seen
    from sales_lines
    where line_source = '855' and return_reason_code is not null
    group by company, return_reason_code
  ), ins as (
    insert into return_reason_catalog (company, code, name, first_seen, last_seen, source)
    select company, code, coalesce(name, ''), first_seen, last_seen, 'data' from seen
    on conflict (company, code) do update set last_seen = greatest(return_reason_catalog.last_seen, excluded.last_seen)
    returning (xmax = 0) as is_new
  )
  select count(*) filter (where is_new) into n from ins;
  return coalesce(n, 0);
end;
$function$;
revoke all on function public.refresh_return_reason_catalog() from public, anon, authenticated;
grant execute on function public.refresh_return_reason_catalog() to service_role;

-- The page's list: catalogue + number of 855 lines per code + the (read-only here) counts_as_return flag.
create or replace function public.get_return_reason_catalog()
returns table (company text, code text, name text, line_count bigint, counts_as_return boolean, first_seen date, last_seen date)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not is_admin_or_above() then return; end if;
  return query
  select c.company, c.code, c.name,
         coalesce(n.cnt, 0)::bigint, r.counts_as_return, c.first_seen, c.last_seen
  from return_reason_catalog c
  left join (select s.company, s.return_reason_code as code, count(*) as cnt
             from sales_lines s where s.line_source = '855' and s.return_reason_code is not null
             group by s.company, s.return_reason_code) n on n.company = c.company and n.code = c.code
  left join return_reason_rules r on r.company = c.company and r.code = c.code
  order by c.company, nullif(regexp_replace(c.code, '\D', '', 'g'), '')::int nulls last, c.code;
end;
$function$;
revoke all on function public.get_return_reason_catalog() from public, anon;
grant execute on function public.get_return_reason_catalog() to authenticated;
