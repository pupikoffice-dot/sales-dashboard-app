-- Security advisor: get_subtree_ids / get_subtree_agent_ids were callable without signing in
-- (default PUBLIC execute plus an explicit anon grant). They return the IDs of everyone under a
-- given user, so only signed-in callers (and the server) should reach them.
-- Used only by signed-in code: row-security policies / functions that pass auth.uid(), and the
-- mobile app's agent list. No policy open to anon or public references them.
revoke execute on function public.get_subtree_ids(uuid)       from public, anon;
revoke execute on function public.get_subtree_agent_ids(uuid) from public, anon;
grant  execute on function public.get_subtree_ids(uuid)       to authenticated, service_role;
grant  execute on function public.get_subtree_agent_ids(uuid) to authenticated, service_role;
