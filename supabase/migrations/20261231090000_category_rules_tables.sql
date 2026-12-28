-- Category rules, step 1: settings, exemptions, permanent number list, uploaded answers, kept category.
-- Only a company with a row in item_category_settings behaves differently; none is inserted here
-- (see supabase/scripts/category_rules_enable_mt.sql).

create table if not exists public.item_category_settings (
  company          text primary key,
  low_stock_limit  int  not null default 20 check (low_stock_limit > 0),
  low_stock_code   text not null default '91' check (btrim(low_stock_code) <> ''),
  never_remove     text[] not null default '{}',   -- category names that are never removed (services have no stock)
  updated_at       timestamptz not null default now()
);

create table if not exists public.item_category_exemptions (
  id          bigserial primary key,
  company     text not null,
  report      text not null check (report in ('add', 'remove', 'both')),
  match       text not null check (match in ('prefix', 'item')),   -- prefix = text before the first hyphen
  value       text not null check (btrim(value) <> ''),
  note        text,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  removed_at  timestamptz,
  removed_by  uuid
);
create unique index if not exists item_category_exemptions_one_active
  on public.item_category_exemptions (company, report, match, upper(btrim(value))) where removed_at is null;

-- Category number <-> name, only ever added to: item_category_codes is rebuilt from each export and forgets
-- a category once its last item loses it.
create table if not exists public.item_category_numbers (
  company        text not null,
  code           text not null,
  name           text not null,
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  primary key (company, code, name)
);

-- Numbers filled in the inquiry file.
create table if not exists public.item_category_answers (
  id              bigserial primary key,
  company         text not null,
  sku             text not null,
  code            text not null,
  name            text not null,
  answered_by     uuid,
  answered_at     timestamptz not null default now(),
  retired_at      timestamptz,
  retired_reason  text
);
create unique index if not exists item_category_answers_one_active
  on public.item_category_answers (company, sku) where retired_at is null;

do $$
declare t text;
begin
  foreach t in array array['item_category_settings','item_category_exemptions','item_category_numbers','item_category_answers']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
  foreach t in array array['item_category_exemptions_id_seq','item_category_answers_id_seq']
  loop
    execute format('revoke all on sequence public.%I from public, anon, authenticated', t);
  end loop;
end $$;

alter table public.item_category_last add column if not exists keep_category text;  -- last category that is not the low-stock one
alter table public.item_category_last add column if not exists keep_code text;
alter table public.item_category_actions add column if not exists to_code text;
alter table public.item_category_actions add column if not exists source text
  check (source in ('low_stock', 'history', 'answer', 'no_stock'));
alter table public.item_category_batches add column if not exists new_removals int not null default 0;

alter table public.item_category_actions drop constraint if exists item_category_actions_status_check;
alter table public.item_category_actions add constraint item_category_actions_status_check
  check (status in ('pending', 'done', 'failed', 'cancelled', 'proposed', 'rejected'));
drop index if exists public.item_category_actions_one_pending;
create unique index item_category_actions_one_pending
  on public.item_category_actions (company, sku) where status in ('pending', 'proposed');

-- Names that stand for the low-stock ("blocked items") category of a company.
create or replace function public.cc_low_names(p_co text)
 returns text[]
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select coalesce(array_agg(distinct name), '{}'::text[]) from item_category_numbers
  where company = p_co
    and code = coalesce((select low_stock_code from item_category_settings where company = p_co), '91');
$function$;
revoke all on function public.cc_low_names(text) from public, anon, authenticated;

create or replace function public.trg_item_category_numbers()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  insert into item_category_numbers as t (company, code, name, first_seen_at, last_seen_at)
  values (new.company, btrim(new.code), btrim(new.description), coalesce(new.updated_at, now()), coalesce(new.updated_at, now()))
  on conflict (company, code, name) do update set last_seen_at = greatest(t.last_seen_at, excluded.last_seen_at);
  return new;
end;
$function$;
revoke all on function public.trg_item_category_numbers() from public, anon, authenticated;

drop trigger if exists item_category_codes_numbers on public.item_category_codes;
create trigger item_category_codes_numbers
  after insert or update on public.item_category_codes
  for each row
  when (new.level = 7 and btrim(coalesce(new.description, '')) not in ('', '--'))
  execute function public.trg_item_category_numbers();

insert into public.item_category_numbers (company, code, name, first_seen_at, last_seen_at)
select company, btrim(code), btrim(description), updated_at, updated_at
from public.item_category_codes
where level = 7 and btrim(coalesce(description, '')) not in ('', '--')
on conflict (company, code, name) do nothing;

-- Same behaviour for last_category / previous_category as before; additionally keeps the last category that is
-- not the low-stock one. Its number arrives in a second step (set_item_catalog_codes), so a new name clears it.
create or replace function public.trg_item_category_last()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_cat  text := btrim(new.tablet_cat);
  v_at   timestamptz := coalesce(new.synced_at, now());
  v_keep boolean;
begin
  if v_cat is null or v_cat = '' then
    return new;   -- empty / removed category: never touches the stored last category
  end if;
  v_keep := not (v_cat = '--' or v_cat = any(cc_low_names(new.company)));
  insert into item_category_last as t
         (company, sku, last_category, category_seen_at, first_seen_with_this_category, keep_category)
  values (new.company, new.sku, v_cat, v_at, v_at, case when v_keep then v_cat end)
  on conflict (company, sku) do update set
    previous_category = case when t.last_category <> excluded.last_category then t.last_category else t.previous_category end,
    changed_at        = case when t.last_category <> excluded.last_category then excluded.category_seen_at else t.changed_at end,
    first_seen_with_this_category =
                        case when t.last_category <> excluded.last_category then excluded.category_seen_at
                             else t.first_seen_with_this_category end,
    category_seen_at  = case when t.last_category <> excluded.last_category then excluded.category_seen_at
                             else greatest(t.category_seen_at, excluded.category_seen_at) end,
    last_category     = excluded.last_category,
    keep_category     = case when v_keep then excluded.keep_category else t.keep_category end,
    keep_code         = case when v_keep and t.keep_category is distinct from excluded.keep_category then null
                             else t.keep_code end;
  return new;
end;
$function$;
revoke all on function public.trg_item_category_last() from public, anon, authenticated;

create or replace function public.trg_item_category_keep_code()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  update item_category_last h set keep_code = btrim(new.tablet_cat_code)
  where h.company = new.company and h.sku = new.sku and h.keep_category = btrim(new.tablet_cat)
    and exists (select 1 from item_category_numbers n
                where n.company = new.company and n.code = btrim(new.tablet_cat_code) and n.name = h.keep_category);
  return new;
end;
$function$;
revoke all on function public.trg_item_category_keep_code() from public, anon, authenticated;

drop trigger if exists item_catalog_category_keep_code on public.item_catalog;
create trigger item_catalog_category_keep_code
  after update of tablet_cat_code on public.item_catalog
  for each row
  when (new.tablet_cat_code is not null and nullif(btrim(new.tablet_cat), '') is not null)
  execute function public.trg_item_category_keep_code();

-- Backfill: the last category, or the one before it when the last is the low-stock one.
update public.item_category_last h set keep_category =
  case when h.last_category <> '--' and not (h.last_category = any(public.cc_low_names(h.company))) then h.last_category
       when h.previous_category <> '--' and not (h.previous_category = any(public.cc_low_names(h.company))) then h.previous_category
  end
where h.keep_category is null;

update public.item_category_last h set keep_code = btrim(c.tablet_cat_code)
from public.item_catalog c
where c.company = h.company and c.sku = h.sku and btrim(c.tablet_cat) = h.keep_category and h.keep_code is null
  and exists (select 1 from public.item_category_numbers n
              where n.company = c.company and n.code = btrim(c.tablet_cat_code) and n.name = h.keep_category);
