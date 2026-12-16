-- Nothing in the web or mobile app calls get_email_by_username; it was open to
-- anyone without a login. Limit it to signed-in users and the service role.
revoke execute on function public.get_email_by_username(text) from public, anon;
grant  execute on function public.get_email_by_username(text) to authenticated, service_role;
