-- Category rules, step 6: fixes from the branch review.
--   1) an exemption prefix typed with a hyphen was saved and matched nothing
--   2) answering the low-stock number in the inquiry file was forgotten at the next run
--   3) renaming the low-stock category in the ERP could overwrite the remembered category

do $do$
declare
  d text;
  patches text[][] := array[
    -- [function signature, text to find, replacement]
    ['public.category_rules_add_keep(text,text,text,text,text)',
     $a$if p_match = 'item' then$a$,
     $b$  -- a prefix is the text before the first hyphen, so it cannot contain one; "DFZ-" is read as "DFZ"
  if p_match = 'prefix' then
    v_value := btrim(rtrim(v_value, '-'));
    if v_value = '' or position('-' in v_value) > 0 then
      raise exception 'a prefix is the text before the first hyphen' using errcode = '22023';
    end if;
  end if;
  if p_match = 'item' then$b$],
    ['public.category_control_apply_rules(text)',
     $a$and (not (c.cat = any(v_low)) or c.cat = a.name);$a$,
     $b$and not (c.cat = any(v_low));$b$]
  ];
  i int;
begin
  for i in 1 .. array_length(patches, 1) loop
    d := pg_get_functiondef(patches[i][1]::regprocedure);
    if (length(d) - length(replace(d, patches[i][2], ''))) / length(patches[i][2]) <> 1 then
      raise exception 'patch %: pattern not found exactly once in %', i, patches[i][1];
    end if;
    execute replace(d, patches[i][2], patches[i][3]);
  end loop;
end $do$;

-- A name that has no number yet never replaces the remembered category: it can be the low-stock category under a new
-- name. The number step below records it once the pair is known. Companies without a number list record as before.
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
  v_keep := not (v_cat = '--' or v_cat = any(cc_low_names(new.company)))
    and (exists (select 1 from item_category_numbers n where n.company = new.company and n.name = v_cat)
         or not exists (select 1 from item_category_numbers n where n.company = new.company));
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
declare
  v_cat  text := btrim(new.tablet_cat);
  v_code text := btrim(new.tablet_cat_code);
begin
  -- only a pair the number list confirms, and never the low-stock category
  if not exists (select 1 from item_category_numbers n
                 where n.company = new.company and n.code = v_code and n.name = v_cat)
     or v_cat = any(cc_low_names(new.company)) then
    return new;
  end if;
  update item_category_last h set keep_category = v_cat, keep_code = v_code
  where h.company = new.company and h.sku = new.sku;
  return new;
end;
$function$;
revoke all on function public.trg_item_category_keep_code() from public, anon, authenticated;
