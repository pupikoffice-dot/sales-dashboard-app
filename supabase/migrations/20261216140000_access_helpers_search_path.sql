-- Pin the search path of the six access helper functions that run with the
-- owner's rights. They only read user_profiles (public) and auth.uid(), so their
-- results do not change. The plain (caller-rights) SQL helpers are left alone on
-- purpose: pinning would stop them being merged into the queries that call them.
alter function public.is_super_admin()               set search_path = 'public';
alter function public.is_admin_or_above()            set search_path = 'public';
alter function public.is_manager_or_above()          set search_path = 'public';
alter function public.get_my_role()                  set search_path = 'public';
alter function public.get_subtree_ids(uuid)          set search_path = 'public';
alter function public.get_subtree_agent_ids(uuid)    set search_path = 'public';
