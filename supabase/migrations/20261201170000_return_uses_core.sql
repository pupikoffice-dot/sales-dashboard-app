-- "Uses of returns": per place in the dashboard, which return REASONS count as a return (admin > Return reasons).
--
-- How it works (plain language):
--   * return_uses              the catalogue: one row per place that shows return data (and whether the place is wired).
--   * return_use_settings      the owner's choices. ONLY differences from today's rule are stored. No row = the place behaves
--                              exactly as before (global rule in return_reason_rules; a reason without a rule counts).
--   * return_use_settings_log  audit trail: who changed what, when.
--   * purchase_return_lines    every return-invoice (type 14) credit line, summed per client/item/month AND reason. Rebuilt by
--                              refresh_purchase_facts, so it is always as fresh as purchase_facts itself.
--   * pf_for_use(use, company) purchase_facts as seen by one place. With no setting it is purchase_facts itself (identical
--                              numbers). With a setting it moves the lines of un-ticked reasons from "returned" to "sold"
--                              (as a negative amount), exactly what the global rule already does for reasons marked "not a
--                              return": net sales never change, only the returned / sold split.
-- Nothing has to be rebuilt when a checkbox is saved: the figures are computed from these tables when a page opens.
-- Document type 18 (cash credit note) stays "sold" everywhere; it is shown in the admin table as not switchable (no reasons).
-- docs_sold / docs_returned and first/last dates are NOT adjusted per place (they are counts of documents, not amounts).

-- 1. Catalogue ------------------------------------------------------------------------------------------------------------
create table if not exists public.return_uses (
  use_id    text primary key,
  sort      integer not null,
  status    text not null check (status in ('wired', 'unaffected', 'not_controlled')),
  label_en  text not null,
  label_he  text not null,
  where_en  text not null,
  where_he  text not null,
  note_en   text,
  note_he   text,
  doc_types text[] not null default '{14}'
);
alter table public.return_uses enable row level security;
drop policy if exists return_uses_read on public.return_uses;
create policy return_uses_read on public.return_uses for select to authenticated using (true);

insert into public.return_uses (use_id, sort, status, label_en, label_he, where_en, where_he, note_en, note_he) values
 ('client_card', 10, 'wired', 'Client card', 'כרטיס לקוח',
  'Returns box, returns per year, return rate, vs last year, same period, returns list, client item sales',
  'תיבת החזרות, החזרות לפי שנה, שיעור החזרות, מול שנה קודמת, אותה תקופה, רשימת החזרות, מכירות פריטים ללקוח', null, null),
 ('chain_card', 20, 'wired', 'Chain card', 'כרטיס רשת',
  'Same boxes as the Client card, for a whole chain', 'אותן תיבות של כרטיס הלקוח, עבור רשת שלמה', null, null),
 ('item_card', 30, 'wired', 'Item card', 'כרטיס פריט',
  'Returned quantity, return rate, months chart, vs last year, returns list', 'כמות מוחזרת, שיעור החזרות, גרף חודשים, מול שנה קודמת, רשימת החזרות', null, null),
 ('yearly_overview', 40, 'wired', 'Yearly data', 'נתונים שנתיים',
  'Returns column, return rate and returned quantity per year', 'עמודת החזרות, שיעור החזרות וכמות מוחזרת לפי שנה', null, null),
 ('yearly_detail', 50, 'wired', 'Year detail (monthly)', 'פירוט שנה (חודשי)',
  'Returns and return rate per month inside a year', 'החזרות ושיעור החזרות לפי חודש בתוך שנה', null, null),
 ('order_reco', 60, 'wired', 'Order recommendation', 'המלצת הזמנה',
  'Sold quantity and the returned quantity of the last 3 months that the order engine subtracts',
  'כמות שנמכרה וכמות ההחזרות של 3 החודשים האחרונים שמנוע ההזמנות מקזז', null, null),
 ('net_only', 70, 'unaffected', 'Places that show net sales only', 'מקומות שמציגים מכירות נטו בלבד',
  'Search lists, chain store table, margin boxes, monthly margin (Oversight / Monthly data), expenses revenue, margin exceptions, sellable-rate',
  'רשימות חיפוש, טבלת חנויות ברשת, תיבות רווחיות, רווחיות חודשית (פיקוח / נתונים חודשיים), הכנסות בהוצאות, חריגות רווחיות, קצב מכירה',
  'These use sales minus returns. A reason moves money between "returned" and "sold" but never changes the net, so a checkbox cannot change them.',
  'מקומות אלה משתמשים במכירות פחות החזרות. סיבה מעבירה סכום בין "הוחזר" ל"נמכר" אך אינה משנה את הנטו, ולכן תיבת סימון לא יכולה לשנות אותם.'),
 ('oversight_returns', 80, 'not_controlled', 'Oversight returns (month to date)', 'החזרות בפיקוח (מתחילת החודש)',
  'Returns box and top-10 returned items on the Oversight page', 'תיבת ההחזרות ועשרת הפריטים המוחזרים המובילים בעמוד הפיקוח',
  'Not controlled yet: this box is built in the browser from the credit-note report (855) rows, which are loaded without their reason. Wiring it means changing the shared sales page loader.',
  'עדיין לא נשלט: התיבה נבנית בדפדפן משורות דוח הזיכויים (855) שנטענות ללא הסיבה. חיבור דורש שינוי בטוען הדף המשותף של נתוני המכירות.'),
 ('credit_check', 90, 'not_controlled', 'Client credit check', 'בדיקת אשראי ללקוח',
  'Credit lines listed with their reasons in the client credit panel', 'שורות זיכוי עם הסיבות שלהן בחלונית האשראי של הלקוח',
  'Not controlled yet: it lists every credit line with its own reason on purpose.', 'עדיין לא נשלט: הוא מציג בכוונה כל שורת זיכוי עם הסיבה שלה.'),
 ('document_lists', 100, 'not_controlled', 'Document lists', 'רשימות מסמכים',
  'Deals per range, MTD client ledger, Sales specifics', 'עסקאות לפי טווח, כרטיס חשבון מתחילת חודש, פירוט מכירות',
  'Not controlled yet: these list documents (types 11-19) as issued; they show no return figure.', 'עדיין לא נשלט: הרשימות מציגות מסמכים (סוגים 11-19) כפי שהונפקו ואין בהן נתון החזרות.')
on conflict (use_id) do nothing;

-- 2. Settings + audit ------------------------------------------------------------------------------------------------------
create table if not exists public.return_use_settings (
  company     text not null,
  use_id      text not null references public.return_uses (use_id),
  reason_code text not null,            -- '' = credit lines with no reason on file
  counts      boolean not null,         -- true = counts as a return in this place
  updated_by  uuid,
  updated_at  timestamptz not null default now(),
  primary key (company, use_id, reason_code)
);
alter table public.return_use_settings enable row level security;
drop policy if exists return_use_settings_read on public.return_use_settings;
create policy return_use_settings_read on public.return_use_settings for select to authenticated using (public.is_super_admin());

create table if not exists public.return_use_settings_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  company     text not null,
  use_id      text not null,
  reason_code text not null,
  old_counts  boolean,
  new_counts  boolean not null,
  by_user     uuid,
  by_email    text
);
alter table public.return_use_settings_log enable row level security;
drop policy if exists return_use_settings_log_read on public.return_use_settings_log;
create policy return_use_settings_log_read on public.return_use_settings_log for select to authenticated using (public.is_super_admin());

-- 3. Return lines by reason -------------------------------------------------------------------------------------------------
create table if not exists public.purchase_return_lines (
  company       text not null,
  client_id     text not null,
  item_sku      text not null,
  year          smallint not null,
  month         smallint not null,
  reason_code   text not null,          -- '' = no reason on file
  qty_returned  numeric not null,
  cash_returned numeric not null,
  in_default    boolean not null,       -- did purchase_facts count these lines as returned when it was built
  primary key (company, client_id, item_sku, year, month, reason_code)
);
alter table public.purchase_return_lines enable row level security;   -- no policy: read only by the definer functions

-- The reason of a credit line = the matching 855 credit-note line (same client, item, date, quantity). If several match,
-- a reason marked "not a return" wins (same as purchase_facts always did), otherwise the highest code.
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
  select p_company, l.client_id, l.item_sku, l.year, l.month, coalesce(x.code, ''),
         sum(abs(l.qty)), sum(abs(l.cash)), not coalesce(x.excl, false)
  from sales_lines l
  left join (
    select r.client_id, r.item_sku, r.line_date, round(abs(r.qty), 2) as q,
           coalesce(min(r.return_reason_code) filter (where u.code is not null and not u.counts_as_return), max(r.return_reason_code)) as code,
           bool_or(u.code is not null and not u.counts_as_return) as excl
    from sales_lines r
    left join return_reason_rules u on u.company = r.company and u.code = r.return_reason_code
    where r.company = p_company and r.line_source = '855'
    group by r.client_id, r.item_sku, r.line_date, round(abs(r.qty), 2)
  ) x on x.client_id = l.client_id and x.item_sku = l.item_sku and x.line_date = l.line_date and x.q = round(abs(l.qty), 2)
  where l.company = p_company and l.client_id is not null and l.item_sku is not null
    and l.line_source like 'rep891%' and l.doc_type = '14' and l.cash < 0
  group by l.client_id, l.item_sku, l.year, l.month, coalesce(x.code, ''), not coalesce(x.excl, false);
  get diagnostics n = row_count;
  return n;
end;
$function$;
revoke all on function public.refresh_return_lines(text) from public, anon, authenticated;

-- 4. purchase_facts as one place sees it ----------------------------------------------------------------------------------
-- Plain SQL, no SECURITY DEFINER: the planner inlines it, so a reader's filters (one client, one year) still use the indexes.
create or replace function public.pf_for_use(p_use text, p_company text)
returns setof public.purchase_facts
language sql
stable
as $function$
  select f.*
    from purchase_facts f
   where f.company = p_company
     and not exists (select 1 from return_use_settings s where s.company = p_company and s.use_id = p_use)
  union all
  select f.company, f.client_id, f.item_sku, f.year, f.month,
         f.qty_sold  - f.qty_returned  + coalesce(a.q, 0),
         f.cash_sold - f.cash_returned + coalesce(a.c, 0),
         f.docs_sold,
         coalesce(a.q, 0), coalesce(a.c, 0), f.docs_returned, f.qty_ordered,
         f.first_date, f.last_date, f.intergroup, f.refreshed_at
    from purchase_facts f
    left join (
      select r.client_id, r.item_sku, r.year, r.month, sum(r.qty_returned) as q, sum(r.cash_returned) as c
        from purchase_return_lines r
        left join return_use_settings s on s.company = r.company and s.use_id = p_use and s.reason_code = r.reason_code
       where r.company = p_company and coalesce(s.counts, r.in_default)
       group by r.client_id, r.item_sku, r.year, r.month
    ) a on a.client_id = f.client_id and a.item_sku = f.item_sku and a.year = f.year and a.month = f.month
   where f.company = p_company
     and exists (select 1 from return_use_settings s where s.company = p_company and s.use_id = p_use);
$function$;
revoke all on function public.pf_for_use(text, text) from public, anon, authenticated;

-- One credit line (client, item, date, quantity) as one place sees it: true = counts as a return there.
-- Same reading as purchase_return_lines: the matching 855 reason ('' if none); setting first, then today's global rule.
create or replace function public.return_line_counts(p_company text, p_use text, p_client text, p_sku text, p_date date, p_qty numeric)
returns boolean
language sql
stable
as $function$
  with m as (
    select coalesce(min(r.return_reason_code) filter (where u.code is not null and not u.counts_as_return), max(r.return_reason_code), '') as code
      from sales_lines r
      left join return_reason_rules u on u.company = r.company and u.code = r.return_reason_code
     where r.company = p_company and r.line_source = '855'
       and r.client_id = p_client and r.item_sku = p_sku and r.line_date = p_date
       and round(abs(r.qty), 2) = round(abs(p_qty), 2)
  )
  select coalesce(
    (select s.counts from return_use_settings s, m where s.company = p_company and s.use_id = p_use and s.reason_code = m.code),
    (select coalesce(u.counts_as_return, true) from m left join return_reason_rules u on u.company = p_company and u.code = m.code),
    true);
$function$;
revoke all on function public.return_line_counts(text, text, text, text, date, numeric) from public, anon, authenticated;

-- 5. Nightly / manual rebuild of purchase_facts also rebuilds the return lines (appended, nothing else changed) -------------
do $patch$
declare d text;
begin
  d := pg_get_functiondef('public.refresh_purchase_facts(text)'::regprocedure);
  if d like '%refresh_return_lines%' then return; end if;
  if position('get diagnostics n = row_count;' in d) = 0 then raise exception 'refresh_purchase_facts: anchor not found'; end if;
  execute replace(d, 'get diagnostics n = row_count;', 'get diagnostics n = row_count;' || E'\n  perform refresh_return_lines(p_company);');
end
$patch$;

-- 6. Admin RPCs (super admin only) ----------------------------------------------------------------------------------------------
create or replace function public.get_return_uses_admin()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set statement_timeout to '30s'
as $function$
declare res jsonb;
begin
  if not is_super_admin() then return null; end if;
  with cos as (select distinct company from purchase_facts),
  codes as (
    select company, code from return_reason_rules
    union select company, return_reason_code from sales_lines where line_source = '855' and return_reason_code is not null
    union select company, reason_code from purchase_return_lines
    union select company, '' from cos
  ),
  txt as (
    select company, return_reason_code as code, max(return_reason) as t
      from sales_lines where line_source = '855' and return_reason_code is not null group by 1, 2
  ),
  amt as (select company, reason_code as code, sum(cash_returned) as cash from purchase_return_lines group by 1, 2)
  select jsonb_build_object(
    'uses', (select coalesce(jsonb_agg(to_jsonb(u) order by u.sort), '[]'::jsonb) from return_uses u),
    'reasons', (select coalesce(jsonb_object_agg(company, arr), '{}'::jsonb) from (
        select c.company, jsonb_agg(jsonb_build_object(
                 'code', c.code, 'text', coalesce(t.t, case when c.code = '' then 'No reason on file' else null end, r.note),
                 'defaultCounts', coalesce(r.counts_as_return, true), 'cash', coalesce(a.cash, 0))
               order by (c.code <> ''), nullif(regexp_replace(c.code, '\D', '', 'g'), '')::bigint nulls last, c.code) as arr
          from codes c
          left join txt t on t.company = c.company and t.code = c.code
          left join return_reason_rules r on r.company = c.company and r.code = c.code
          left join amt a on a.company = c.company and a.code = c.code
         group by c.company) z),
    'settings', (select coalesce(jsonb_agg(jsonb_build_object('company', company, 'use', use_id, 'code', reason_code, 'counts', counts)), '[]'::jsonb)
                   from return_use_settings),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('at', at, 'company', company, 'use', use_id, 'code', reason_code,
                   'old', old_counts, 'new', new_counts, 'by', by_email) order by id desc), '[]'::jsonb)
              from (select * from return_use_settings_log order by id desc limit 30) l)
  ) into res;
  return res;
end;
$function$;
revoke all on function public.get_return_uses_admin() from public, anon;
grant execute on function public.get_return_uses_admin() to authenticated;

create or replace function public.save_return_use_setting(p_company text, p_use text, p_code text, p_counts boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $function$
declare dflt boolean; old boolean; v_code text := coalesce(p_code, '');
begin
  if not is_super_admin() then return null; end if;
  if p_counts is null or p_company is null then return jsonb_build_object('error', 'Missing value.'); end if;
  if not exists (select 1 from return_uses where use_id = p_use and status = 'wired') then
    return jsonb_build_object('error', 'This place is not controlled by the table.');
  end if;
  -- the return lines are filled by the nightly rebuild; make sure this company has them before a setting depends on them
  if not exists (select 1 from purchase_return_lines where company = p_company limit 1)
     and exists (select 1 from purchase_facts where company = p_company limit 1) then
    perform refresh_return_lines(p_company);
  end if;
  select coalesce((select counts_as_return from return_reason_rules where company = p_company and code = v_code), true) into dflt;
  select counts into old from return_use_settings where company = p_company and use_id = p_use and reason_code = v_code;
  if p_counts = dflt then
    delete from return_use_settings where company = p_company and use_id = p_use and reason_code = v_code;
  else
    insert into return_use_settings (company, use_id, reason_code, counts, updated_by, updated_at)
    values (p_company, p_use, v_code, p_counts, auth.uid(), now())
    on conflict (company, use_id, reason_code) do update set counts = excluded.counts, updated_by = excluded.updated_by, updated_at = now();
  end if;
  if old is distinct from (case when p_counts = dflt then null else p_counts end) then
    insert into return_use_settings_log (company, use_id, reason_code, old_counts, new_counts, by_user, by_email)
    values (p_company, p_use, v_code, coalesce(old, dflt), p_counts, auth.uid(), auth.jwt() ->> 'email');
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.save_return_use_setting(text, text, text, boolean) from public, anon;
grant execute on function public.save_return_use_setting(text, text, text, boolean) to authenticated;
