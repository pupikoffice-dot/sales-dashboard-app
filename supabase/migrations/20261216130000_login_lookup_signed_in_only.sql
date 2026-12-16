-- Run only AFTER the web app that builds the username sign-in address itself is
-- live. The login screen no longer calls resolve_dashboard_login, so it no longer
-- needs to be open to people without a login (it told them which usernames exist).
revoke execute on function public.resolve_dashboard_login(text) from public, anon;
grant  execute on function public.resolve_dashboard_login(text) to authenticated, service_role;
