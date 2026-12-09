-- media_access: what the media Worker learns about the caller in a school.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set mona  '''68686868-6161-6161-6161-616161616161'''
\set tina  '''68686868-6262-6262-6262-626262626262'''
\set olaf  '''68686868-6363-6363-6363-636363636363'''

set role authenticated;
select t_login(:mona, 'mona@sekolah-m.edu.my');
select create_school('smk media', 'menengah', 2027::smallint, 'Mona Admin') as ms \gset
reset role;
insert into school_members (school_id, user_id, role) values (:'ms', :tina, 'teacher');

set role authenticated;
select t_login(:mona, 'mona@sekolah-m.edu.my');
select t_assert(media_access(:'ms') = jsonb_build_object('user_id', :mona::uuid, 'role', 'admin', 'subscription', app.subscription_state(:'ms')),
  'admin: own id, role and subscription state');
select t_login(:tina, 'tina@sekolah-m.edu.my');
select t_assert(media_access(:'ms') ->> 'role' = 'teacher', 'teacher: role teacher');
select t_login(:olaf, 'olaf@lain.edu.my');
select t_assert(media_access(:'ms') is null, 'another school''s user: null');
select t_assert(media_access(gen_random_uuid()) is null, 'unknown school: null');
reset role;

update schools set plan_expires_at = now() - interval '30 days' where id = :'ms';
set role authenticated;
select t_login(:tina, 'tina@sekolah-m.edu.my');
select t_assert(media_access(:'ms') ->> 'subscription' = 'expired', 'expired subscription is reported');
reset role;

set role anon;
select t_expect_fail($$select public.media_access(gen_random_uuid())$$, 'anon cannot call media_access');
reset role;
