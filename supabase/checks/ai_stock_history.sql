-- Check for 20261231100000_ai_stock_full_history: the assistant's stock history reaches the latest recorded day,
-- for Pupik as well. Reads only (one DO block, nothing written), so it is safe on BETA and on production.
do $$
declare u uuid; co text; res jsonb; v_last date; v_calc date;
begin
  -- act as a super admin for this statement only
  for u in select id from auth.users loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', u::text, true);
    exit when is_super_admin() and (ai_gate()).user_id is not null;
  end loop;
  assert is_super_admin(), 'no super admin found to run the check as';

  foreach co in array array['mt', 'pupik'] loop
    select max(day) into v_last from stock_daily where company = co;
    res := ai_stock_history(co);
    assert res is not null, co || ': no access';
    assert res->>'noData' is null, co || ': history refused: ' || coalesce(res->>'note', '');
    assert (res->>'historyTo')::date = v_last, co || ': history stops at ' || (res->>'historyTo') || ', recorded to ' || v_last;
    assert res->>'incompleteAfter' is null, co || ': still says later days are incomplete';
    assert (res->'end'->>'qty')::numeric > 0, co || ': latest day has no stock';
    -- a day the recorder missed was calculated: the answer must flag it
    select max(g.day) into v_calc from stock_gap_days g
     where g.company = co and exists (select 1 from stock_daily d where d.company = co and d.day = g.day and d.estimated);
    assert v_calc is not null, co || ': no calculated day to look at';
    res := ai_stock_history(co, v_calc, v_calc);
    assert (res->'end'->>'estimated')::boolean, co || ': ' || v_calc || ' not flagged as estimated';
  end loop;
end $$;
