-- Assertion helpers shared by every *_test.sql suite.
create or replace function public.t_login(p_uid uuid, p_email text) returns void
language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, false),
         set_config('request.jwt.claims', json_build_object('sub', p_uid, 'email', p_email)::text, false);
$$;
create or replace function public.t_expect_fail(p_sql text, p_label text) returns void
language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED FAILURE but succeeded: %', p_label;
exception
  when raise_exception then
    if sqlerrm like 'EXPECTED FAILURE%' then raise; end if;
  when syntax_error or undefined_column or undefined_function or undefined_table then
    raise exception 'TEST BUG (%): % — %', sqlstate, p_label, sqlerrm;
  when others then
    raise notice 'ok - % [% %]', p_label, sqlstate, sqlerrm;   -- expected
end $$;
create or replace function public.t_assert(p_cond boolean, p_label text) returns void
language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'ASSERT FAILED: %', p_label; end if;
  raise notice 'ok - %', p_label;
end $$;
grant execute on function public.t_login, public.t_expect_fail, public.t_assert to authenticated, service_role;
