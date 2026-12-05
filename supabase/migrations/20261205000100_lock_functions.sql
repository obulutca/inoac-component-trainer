-- Functions are not for anonymous callers. Trigger functions are not for anyone to call directly
-- (triggers still fire; EXECUTE is only checked when a trigger is created).
-- my_role / is_admin / can_edit / can_view stay callable by signed-in users because the
-- row level security policies use them. delete_sample_data checks for admin inside.

revoke execute on all functions in schema public from public, anon;

revoke execute on function public.handle_new_user() from authenticated;
revoke execute on function public.links_touch() from authenticated;
revoke execute on function public.photos_touch() from authenticated;
revoke execute on function public.items_guard() from authenticated;

alter default privileges in schema public revoke execute on functions from public, anon;
