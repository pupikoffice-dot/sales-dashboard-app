-- Monkeytime warehouse 002: goods held for the next product list. Admin and super_admin only.
-- Deliberately separate from inventory, so it never reaches stock totals, history, orders, the portal or the assistant.

create table if not exists public.held_stock (
  company     text not null,
  sku         text not null,
  description text,
  qty_unalloc numeric not null default 0,
  qty_alloc   numeric not null default 0,
  primary key (company, sku)
);

-- one row per company: when the loaded file was written; null = there is no current list
create table if not exists public.held_stock_status (
  company          text primary key,
  file_modified_at timestamptz,
  items            integer not null default 0,
  loaded_at        timestamptz not null default now()
);

alter table public.held_stock enable row level security;
alter table public.held_stock_status enable row level security;
revoke all on public.held_stock, public.held_stock_status from anon, authenticated;
grant select on public.held_stock, public.held_stock_status to authenticated;

drop policy if exists held_stock_admin_read on public.held_stock;
create policy held_stock_admin_read on public.held_stock for select to authenticated using (is_admin_or_above());
drop policy if exists held_stock_status_admin_read on public.held_stock_status;
create policy held_stock_status_admin_read on public.held_stock_status for select to authenticated using (is_admin_or_above());

-- swaps the list and its status together (one transaction); only the sync may call it
create or replace function public.replace_held_stock(p_company text, p_rows jsonb, p_file_modified timestamptz)
returns void
language sql
security invoker
set search_path = 'public'
as $$
  delete from held_stock where company = p_company;
  insert into held_stock (company, sku, description, qty_unalloc, qty_alloc)
  select p_company, r.sku, r.description, coalesce(r.qty_unalloc, 0), coalesce(r.qty_alloc, 0)
  from jsonb_to_recordset(p_rows) as r(sku text, description text, qty_unalloc numeric, qty_alloc numeric);
  insert into held_stock_status (company, file_modified_at, items, loaded_at)
  values (p_company, p_file_modified, jsonb_array_length(p_rows), now())
  on conflict (company) do update
    set file_modified_at = excluded.file_modified_at, items = excluded.items, loaded_at = excluded.loaded_at;
$$;

revoke all on function public.replace_held_stock(text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.replace_held_stock(text, jsonb, timestamptz) to service_role;
