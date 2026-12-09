-- Who the caller is in a school, for the media Worker (workers/media, docs/MEDIA.md).
-- The Worker forwards the user's own token, so the database decides access exactly
-- as it does for every other request. Null when the caller is not a member.
create function public.media_access(p_school uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', m.user_id,
    'role', m.role,
    'subscription', app.subscription_state(m.school_id))
  from public.school_members m
  where m.school_id = p_school and m.user_id = (select auth.uid())
$$;
revoke execute on function public.media_access(uuid) from public, anon;
grant execute on function public.media_access(uuid) to authenticated;
