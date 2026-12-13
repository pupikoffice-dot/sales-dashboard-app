-- Stage 4b: nightly digests for every company, not only Pupik.
-- ai_build_digests(company) already works for any company; this wrapper runs it for all four and skips a company whose
-- sales data has not moved for 14 days (its digests are removed instead, so the AI never reports old data as current).

create or replace function public.ai_build_all_digests()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare c text; last_d date; res jsonb := '{}'::jsonb;
begin
  foreach c in array array['pupik', 'mt', 'grow', 'gold'] loop
    select max(line_date) into last_d from sales_lines where company = c and line_source ilike 'rep891%' and line_date <= current_date;
    if last_d is null or last_d < current_date - 14 then
      delete from ai_digests where company = c;
      res := res || jsonb_build_object(c, 'skipped: no sales since ' || coalesce(last_d::text, 'ever'));
    else
      begin
        res := res || jsonb_build_object(c, public.ai_build_digests(c));
      exception when others then
        res := res || jsonb_build_object(c, 'error: ' || sqlerrm);   -- one company failing must not stop the others
      end;
    end if;
  end loop;
  return res;
end;
$function$;
revoke all on function public.ai_build_all_digests() from public, anon, authenticated;
grant execute on function public.ai_build_all_digests() to service_role;

select cron.unschedule('ai-build-digests') where exists (select 1 from cron.job where jobname = 'ai-build-digests');
select cron.schedule('ai-build-digests', '15 3 * * *', $$select public.ai_build_all_digests()$$);
