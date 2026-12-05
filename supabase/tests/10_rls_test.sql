-- Tenant-isolation & permission tests. Run with: npm run test:db
-- Every assertion raises on failure; ON_ERROR_STOP makes psql exit non-zero.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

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
grant execute on function public.t_login, public.t_expect_fail, public.t_assert to authenticated;

\set alice '''11111111-1111-1111-1111-111111111111'''
\set bob   '''22222222-2222-2222-2222-222222222222'''
\set cikgu '''33333333-3333-3333-3333-333333333333'''

set role authenticated;

-- 1. Onboarding ------------------------------------------------------------
select t_login(:alice, 'alice@sekolah-a.edu.my');
select create_school('smk contoh jaya', 'menengah', 2026::smallint, 'Alice Admin', 'TEA1234') as school_a \gset
select t_login(:bob, 'bob@sekolah-b.edu.my');
select create_school('sk lain', 'rendah', 2026::smallint, 'Bob Admin') as school_b \gset

select t_assert((select count(*) = 1 from schools), 'bob sees only his own school');

-- 2. Import ----------------------------------------------------------------
select t_login(:alice, 'alice@sekolah-a.edu.my');
select t_assert((select count(*) = 1 from schools), 'alice sees only her own school');
select import_students(:'school_a', 2026::smallint, '[
  {"name":"Naufal  Aiman bin Mohd Noor","ic_no":"110203-03-1235","grade":1,"class_name":"1 amanah","units":{"PBB":"Pengakap","KP":"Kelab Robotik","SP":"Bola Sepak","RS":"Rumah Kuning"}},
  {"name":"Hana Sofea binti Aziz","ic_no":"110405031234","grade":1,"class_name":"1 Amanah","units":{"PBB":"Pengakap","SP":"Catur"}},
  {"name":"Rajesh a/l Kumar","grade":1,"class_name":"1 Cemerlang","gender":"L","units":{"PBB":"pengakap"}}
]'::jsonb) as r1 \gset
select t_assert((:'r1'::jsonb ->> 'inserted')::int = 3 and (:'r1'::jsonb ->> 'units_created')::int = 5, 'import creates 3 students and 5 units (case-insensitive unit match)');
select t_assert((select gender from students where name like 'NAUFAL%') = 'L' and (select gender from students where name like 'HANA%') = 'P', 'gender derived from IC parity');
-- re-import is idempotent (match by IC), and moving unit resets position
select import_students(:'school_a', 2026::smallint, '[{"name":"Naufal Aiman bin Mohd Noor","ic_no":"110203031235","grade":1,"class_name":"1 Amanah","units":{"PBB":"Puteri Islam"}}]'::jsonb) as r2 \gset
select t_assert((:'r2'::jsonb ->> 'updated')::int = 1 and (select count(*) from students) = 3, 're-import updates instead of duplicating');

select id as unit_pengakap from units where name = 'PENGAKAP' \gset
select id as stu_naufal from students where name like 'NAUFAL%' \gset
select id as stu_hana from students where name like 'HANA%' \gset
select id as stu_rajesh from students where name like 'RAJESH%' \gset

-- 3. Isolation -------------------------------------------------------------
select t_login(:bob, 'bob@sekolah-b.edu.my');
select t_assert((select count(*) = 0 from students), 'bob cannot see school A students');
select t_assert((select count(*) = 0 from student_identities), 'bob cannot see school A IC numbers');
select t_expect_fail(format($q$select save_meeting('{"unit_id":"%s","year":2026,"meeting_no":1,"date":"2026-10-21","objective":"Latihan","reflection":"Bagus","prepared_by_name":"X","prepared_by_title":"Y"}')$q$, :'unit_pengakap'), 'bob cannot write report for school A unit');
update schools set name = 'HACKED' where id = :'school_a';  -- RLS: silently 0 rows
select t_assert((select count(*) = 0 from schools where name = 'HACKED'), 'bob cannot rename school A');
select t_expect_fail(format($q$select import_students('%s', 2026::smallint, '[]')$q$, :'school_a'), 'bob cannot import into school A');

-- 4. Invite teacher --------------------------------------------------------
select t_login(:alice, 'alice@sekolah-a.edu.my');
insert into teachers (school_id, name, email, title) values (:'school_a', 'PN. ROSMAH BINTI YAACOB', 'Cikgu@Sekolah-A.edu.my', 'GURU PENASIHAT')
returning id as t_cikgu \gset

select t_login(:cikgu, 'cikgu@sekolah-a.edu.my');
select t_assert(accept_invites() = 1, 'teacher claims invite by e-mail (case-insensitive)');
select t_assert(accept_invites() = 0, 'accept_invites is idempotent');
select t_assert((select count(*) = 3 from students), 'teacher sees school students');
select t_assert((select count(*) = 0 from student_identities), 'teacher cannot see IC numbers (PDPA)');
select t_expect_fail(format($q$insert into units (school_id, component, name) values ('%s','KP','KELAB X')$q$, :'school_a'), 'teacher cannot create units');

-- 5. Advisor-scoped reports ------------------------------------------------
\set meeting_json '''{"unit_id":"%s","year":2026,"meeting_no":1,"date":"2026-10-21","start_time":"14:30","end_time":"16:00","venue":"Dataran","objective":"Latihan Ikatan dan Simpulan Asas","activities":["Taklimat"," ","Latihan"],"reflection":"Ahli berminat.","prepared_by_name":"PN. ROSMAH","prepared_by_title":"GURU PENASIHAT","teacher_ids":["%s"],"attendance":[{"student_id":"%s","present":true},{"student_id":"%s","present":false}]}'''
select t_expect_fail(format('select save_meeting(%L::jsonb)', format(:meeting_json, :'unit_pengakap', :'t_cikgu', :'stu_hana', :'stu_rajesh')), 'non-advisor teacher cannot file report');

select t_login(:alice, 'alice@sekolah-a.edu.my');
insert into unit_advisors (school_id, unit_id, teacher_id, year) values (:'school_a', :'unit_pengakap', :'t_cikgu', 2026);

select t_login(:cikgu, 'cikgu@sekolah-a.edu.my');
select save_meeting(format(:meeting_json, :'unit_pengakap', :'t_cikgu', :'stu_hana', :'stu_rajesh')::jsonb) as m1 \gset
select t_assert((select present = 1 and total = 2 from meeting_summary where id = :'m1'), 'meeting_summary counts attendance');
select t_assert((select present = 1 and total = 1 from student_attendance_summary where student_id = :'stu_hana' and component = 'PBB'), 'student_attendance_summary aggregates per component');
select t_assert((select activities = array['Taklimat', 'Latihan'] from meetings where id = :'m1'), 'blank activities are dropped');
select t_expect_fail(format('select save_meeting(%L::jsonb)', format(:meeting_json, :'unit_pengakap', :'t_cikgu', :'stu_hana', :'stu_rajesh')), 'duplicate meeting number rejected');
-- update path keeps id and replaces attendance
select save_meeting((format(:meeting_json, :'unit_pengakap', :'t_cikgu', :'stu_hana', :'stu_rajesh')::jsonb
  || jsonb_build_object('id', :'m1', 'attendance', jsonb_build_array(jsonb_build_object('student_id', :'stu_hana', 'present', true))))) as m1b \gset
select t_assert(:'m1' = :'m1b' and (select total = 1 from meeting_summary where id = :'m1'), 'update replaces attendance');
delete from meetings where id = :'m1';  -- RLS: silently 0 rows
select t_assert((select count(*) = 1 from meetings), 'teacher cannot delete a submitted report');

-- 6. Cross-tenant FK guard (even for an admin) ------------------------------
select t_login(:bob, 'bob@sekolah-b.edu.my');
select import_students(:'school_b', 2026::smallint, '[{"name":"Murid B","grade":3,"class_name":"3 Bestari"}]'::jsonb);
select id as stu_b from students limit 1 \gset
select t_login(:alice, 'alice@sekolah-a.edu.my');
select t_expect_fail(format($q$insert into attendance (school_id, meeting_id, student_id, present) values ('%s','%s','%s', true)$q$, :'school_a', :'m1', :'stu_b'), 'cannot attach other school student');
select t_assert((select count(*) = 1 from attendance where meeting_id = :'m1'), 'attendance unchanged after cross-tenant attempt');

-- 7. OPR ------------------------------------------------------------------
select t_login(:cikgu, 'cikgu@sekolah-a.edu.my');
select save_program(jsonb_build_object(
  'school_id', :'school_a', 'year', 2026, 'type', 'kejohanan', 'name', 'Kejohanan Catur Daerah', 'level', 'daerah',
  'start_date', '2026-10-10', 'end_date', '2026-10-11', 'venue', 'SMK Bukit Besi', 'prepared_by_name', 'PN. ROSMAH',
  'participant_ids', jsonb_build_array(:'stu_rajesh'),
  'achievements', jsonb_build_array(jsonb_build_object('placement', 'johan', 'kind', 'individu', 'category', 'B15', 'event', 'Catur', 'student_ids', jsonb_build_array(:'stu_hana')))
)) as p1 \gset
select t_assert((select count(*) = 2 from program_participants where program_id = :'p1'), 'achievers are auto-added as participants');
select t_expect_fail(format($q$select save_program(jsonb_build_object('school_id','%s','year',2026,'type','program','name','X Y Z','level','sekolah','start_date','2026-01-01','venue','Dewan','prepared_by_name','B'))$q$, :'school_b'), 'cannot file OPR into another school');

-- 8. Storage --------------------------------------------------------------
insert into storage.objects (bucket_id, name, owner_id) values ('school-media', :'school_a' || '/meetings/2026/a.jpg', :cikgu);
select t_expect_fail(format($q$insert into storage.objects (bucket_id, name) values ('school-media', '%s/x.jpg')$q$, :'school_b'), 'cannot upload into other school folder');
select t_expect_fail($q$insert into storage.objects (bucket_id, name) values ('school-media', 'not-a-uuid/x.jpg')$q$, 'malformed path rejected');
select t_login(:bob, 'bob@sekolah-b.edu.my');
select t_assert((select count(*) = 0 from storage.objects), 'bob cannot list school A media');
select t_assert((select count(*) = 0 from meeting_summary) and (select count(*) = 0 from student_attendance_summary), 'views respect RLS (security_invoker)');

-- 9. Admin guard & year roll-over -----------------------------------------
select t_login(:alice, 'alice@sekolah-a.edu.my');
select t_expect_fail(format($q$delete from school_members where school_id = '%s' and user_id = '%s'$q$, :'school_a', :alice), 'last admin cannot be removed');
select t_assert((select count(*) = 1 from school_members where role = 'admin' and school_id = :'school_a'), 'admin still present');
select t_expect_fail(format($q$select promote_year('%s', 2028::smallint)$q$, :'school_a'), 'cannot skip a year');
select promote_year(:'school_a', 2027::smallint) as py \gset
select t_assert((:'py'::jsonb ->> 'promoted')::int = 3 and (select current_year = 2027 from schools where id = :'school_a'), 'promote_year advances grade & year');
select t_assert((select count(*) = 1 from memberships where year = 2027 and component = 'RS'), 'Rumah Sukan carried into new year');
select t_assert((select count(*) > 0 from audit_log), 'audit log populated and readable by admin');

select t_login(:cikgu, 'cikgu@sekolah-a.edu.my');
select t_assert((select count(*) = 0 from audit_log), 'teacher cannot read audit log');

reset role;
\echo 'ALL RLS TESTS PASSED'
