-- Category rules: the lists of a company are for its admins only (owner, 1/1/2027).
-- Admins, super admins and listed category writers see them (cc_can_write()); other users of that company
-- still get 'rulesCompanies', so the old screen stays switched off for it, but no rows.
-- The existing function keeps all its logic and company checks; it becomes internal and is wrapped.

alter function public.get_category_rules() rename to category_rules_payload;
revoke all on function public.category_rules_payload() from public, anon, authenticated;

create function public.get_category_rules()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set statement_timeout to '60s'
as $function$
declare r jsonb;
begin
  r := category_rules_payload();
  if cc_can_write() then return r; end if;
  return r || jsonb_build_object('update', '[]'::jsonb, 'proposals', '[]'::jsonb, 'removals', '[]'::jsonb,
                                 'inquiry', '[]'::jsonb, 'numbers', '[]'::jsonb, 'keeps', '[]'::jsonb);
end;
$function$;

revoke all on function public.get_category_rules() from public, anon;
grant execute on function public.get_category_rules() to authenticated;
