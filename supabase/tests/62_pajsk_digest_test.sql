-- Monthly PAJSK digest: opt-out, due schools, input in engine shape, enqueue, claim.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set mona  '''31313131-3131-3131-3131-313131313131'''
\set pkm   '''32323232-3131-3131-3131-313131313131'''
\set tom   '''33333333-3131-3131-3131-313131313131'''
\set nora  '''34343434-3131-3131-3131-313131313131'''

-- Setup: school M — admin Mona + PK, teacher Tom. School N (Nora), no contact e-mail.
set role authenticated;
select t_login(:mona, 'mona@sekolah-m.edu.my');
select create_school('smk digest', 'menengah', 2027::smallint, 'Mona Admin') as sm \gset
select import_students(:'sm', 2027::smallint, '[
  {"name":"Murid Satu","grade":4,"class_name":"4 Amanah","gender":"L","units":{"SP":"Bola Jaring","KP":"Robotik"}},
  {"name":"Murid Dua","grade":4,"class_name":"4 Amanah","gender":"P","units":{"SP":"Bola Jaring"}},
  {"name":"Murid Pindah","grade":4,"class_name":"4 Amanah","gender":"P","units":{"SP":"Bola Jaring"}}
]'::jsonb) \g /dev/null
select id as s1 from students where school_id = :'sm' and name = 'MURID SATU' \gset
select id as s2 from students where school_id = :'sm' and name = 'MURID DUA' \gset
select id as s3 from students where school_id = :'sm' and name = 'MURID PINDAH' \gset
select id as u_bj from units where school_id = :'sm' and name = 'BOLA JARING' \gset
insert into teachers (school_id, name, email) values (:'sm', 'PK MONA', 'PK@Sekolah-M.edu.my');
insert into teachers (school_id, name, email) values (:'sm', 'TOM', 'tom@sekolah-m.edu.my');
select t_login(:pkm, 'pk@sekolah-m.edu.my');
select accept_invites() \g /dev/null
select t_login(:tom, 'tom@sekolah-m.edu.my');
select accept_invites() \g /dev/null
select t_login(:mona, 'mona@sekolah-m.edu.my');
update school_members set role = 'pk' where school_id = :'sm' and user_id = :pkm;
select t_login(:nora, 'nora@sekolah-n.edu.my');
select create_school('sk digest', 'rendah', 2027::smallint, 'Nora Admin') as sn \gset

reset role;
update teachers set email = null where school_id = :'sn';
update students set status = 'pindah' where id = :'s3';
update schools set plan = 'basic', plan_expires_at = '2027-12-31 04:00+00' where id = :'sm';
update schools set plan = 'trial', plan_expires_at = '2027-12-31 04:00+00' where id = :'sn';
-- Records the engine reads: two meetings (one attended), a zon programme, an assessment, an ekstra.
insert into meetings (school_id, year, unit_id, meeting_no, date, objective, reflection, prepared_by_name, prepared_by_title)
select :'sm', 2027, :'u_bj', n, date '2027-02-01' + n, 'Latihan asas', 'Baik', 'TOM', 'Guru Penasihat' from generate_series(1, 2) n;
insert into attendance (school_id, meeting_id, student_id, present)
select :'sm', m.id, :'s1', m.meeting_no = 1 from meetings m where m.unit_id = :'u_bj';
insert into programs (school_id, year, type, name, level, start_date, venue, component, unit_id, prepared_by_name)
values (:'sm', 2027, 'kejohanan', 'Bola Jaring MSS Zon', 'zon', '2027-03-10', 'Stadium', 'SP', :'u_bj', 'TOM') returning id as p1 \gset
insert into program_participants (school_id, program_id, student_id, involvement) values (:'sm', :'p1', :'s1', 1), (:'sm', :'p1', :'s2', 3);
insert into achievements (school_id, program_id, placement, kind) values (:'sm', :'p1', 'naib_johan', 'berkumpulan') returning id as a1 \gset
insert into achievement_students (school_id, achievement_id, student_id) values (:'sm', :'a1', :'s1');
insert into pajsk_assessments (school_id, year, student_id, component, komitmen, sumbangan, aktif)
values (:'sm', 2027, :'s1', 'SP', 8, 10, true);
insert into pajsk_extras (school_id, year, student_id, element, marks) values (:'sm', 2027, :'s2', 'nilam', 5);
insert into pajsk_rubrics (school_id, year, rubric) values (:'sm', 2026, '{"version":2,"max":{"jawatan":10}}');

create temp table d_now (label text primary key, at timestamptz);
insert into d_now values
  ('mar-day', '2027-03-02 02:00+00'),     -- 10:00 MYT
  ('mar-night', '2027-03-02 14:00+00'),   -- 22:00 MYT
  ('feb-day', '2027-02-15 02:00+00'),
  ('dec-day', '2027-12-01 02:00+00'),
  ('mar-31-late', '2027-03-31 17:00+00'), -- 01:00 MYT on 1 April: April's key, but night
  ('apr-day', '2027-04-01 02:00+00');
grant select on d_now to service_role, authenticated;
create function pg_temp.due(p_label text, p_school uuid) returns boolean language sql as $$
  select exists (select 1 from public.pajsk_digest_due((select at from d_now where label = p_label), 100) d where d.school_id = p_school)
$$;

-- 1. Who may call --------------------------------------------------------------
set role authenticated;
select t_login(:mona, 'mona@sekolah-m.edu.my');
select t_expect_fail('select * from pajsk_digest_due()', 'staff cannot list due digests');
select t_expect_fail(format('select pajsk_digest_input(%L, 2027::smallint)', :'sm'), 'staff cannot read the raw digest input');
select t_expect_fail(format('select pajsk_digest_enqueue(%L, %L, %L)', :'sm', '2027-03', '{}'), 'staff cannot enqueue');

-- 2. Opt-out column: staff of the school may switch it; a teacher may not; another school may not
select t_assert((select pajsk_digest from schools where id = :'sm'), 'digest is on by default');
update schools set pajsk_digest = false where id = :'sm';
select t_assert(not (select pajsk_digest from schools where id = :'sm'), 'admin switches the digest off');
update schools set pajsk_digest = true where id = :'sm';
select t_login(:tom, 'tom@sekolah-m.edu.my');
update schools set pajsk_digest = false where id = :'sm';
select t_login(:nora, 'nora@sekolah-n.edu.my');
update schools set pajsk_digest = false where id = :'sm';
reset role;
select t_assert((select pajsk_digest from schools where id = :'sm'), 'teacher and other schools cannot switch it off (RLS)');

-- 3. Due --------------------------------------------------------------------------
set role service_role;
select t_assert(pg_temp.due('mar-day', :'sm'), 'due in March, office hours');
select t_assert(not pg_temp.due('mar-night', :'sm'), 'never at night (Malaysia time)');
select t_assert(not pg_temp.due('feb-day', :'sm'), 'not in February (too early in the year)');
select t_assert(not pg_temp.due('dec-day', :'sm'), 'not in December (school holidays)');
select t_assert(not pg_temp.due('mar-31-late', :'sm'), '01:00 MYT on 1 April is night: nothing due');
select t_assert((select not d.pro and d.month = '2027-03' and d.year = 2027 and d.school_name = 'SMK DIGEST'
                   and d.recipients = array['mona@sekolah-m.edu.my', 'pk@sekolah-m.edu.my']
                 from pajsk_digest_due((select at from d_now where label = 'mar-day'), 100) d where d.school_id = :'sm'),
  'basic plan: no Pro; month key in MYT; admin + PK as recipients (teacher excluded)');
select t_assert((select d.pro from pajsk_digest_due((select at from d_now where label = 'mar-day'), 100) d where d.school_id = :'sn'),
  'trial school gets the Pro digest');

-- 4. Input in the engine's shape ---------------------------------------------------
select pajsk_digest_input(:'sm', 2027::smallint) as inp \gset
select t_assert((select jsonb_array_length(:'inp'::jsonb -> 'students') = 2), 'only active students (transferred one excluded)');
select t_assert((select (:'inp'::jsonb -> 'students' -> 0) ?& array['id', 'name', 'className']), 'student fields are camelCase');
select t_assert((select x -> 'present' = '1' and x -> 'total' = '2' and x ->> 'component' = 'SP'
                 from jsonb_array_elements(:'inp'::jsonb -> 'attendance') x where x ->> 'studentId' = :'s1'), 'attendance summary per component');
select t_assert((select p -> 'involvement' = jsonb_build_object(:'s2', 3) and jsonb_array_length(p -> 'participantIds') = 2
                   and p -> 'achievements' -> 0 ->> 'placement' = 'naib_johan'
                   and p -> 'achievements' -> 0 -> 'studentIds' = jsonb_build_array(:'s1')
                 from jsonb_array_elements(:'inp'::jsonb -> 'programs') p), 'programme with involvement (non-default only) and achievements');
select t_assert((select a -> 'aktif' = 'true' and a -> 'komitmen' = '8' from jsonb_array_elements(:'inp'::jsonb -> 'assessments') a),
  'assessments carry aktif and marks');
select t_assert((select jsonb_array_length(:'inp'::jsonb -> 'memberships') = 4 and jsonb_array_length(:'inp'::jsonb -> 'extras') = 1
                   and jsonb_array_length(:'inp'::jsonb -> 'rubrics') = 1), 'memberships, extras and earlier rubrics included');
select t_assert((select pajsk_digest_input(:'sn', 2027::smallint) = jsonb_build_object(
                   'rubrics', '[]'::jsonb, 'students', '[]'::jsonb, 'units', '[]'::jsonb, 'memberships', '[]'::jsonb,
                   'attendance', '[]'::jsonb, 'programs', '[]'::jsonb, 'assessments', '[]'::jsonb, 'extras', '[]'::jsonb,
                   'advisors', '[]'::jsonb)),
  'empty school: every list present and empty');

-- 5. Enqueue -------------------------------------------------------------------------
select t_expect_fail(format('select pajsk_digest_enqueue(%L, %L, %L)', :'sm', '2027-13', '{}'), 'bad month rejected');
select t_expect_fail(format('select pajsk_digest_enqueue(%L, %L, %L)', :'sm', '2027-03', '[]'), 'payload must be an object');
select t_assert((pajsk_digest_enqueue(:'sm', '2027-03', '{"near":2}') ->> 'recorded')::boolean, 'March digest enqueued');
select t_assert(not (pajsk_digest_enqueue(:'sm', '2027-03', '{"near":9}') ->> 'recorded')::boolean, 'second enqueue for the month is a no-op');
select t_assert((select status = 'pending' and payload = '{"near":2}' and recipients = array['mona@sekolah-m.edu.my', 'pk@sekolah-m.edu.my']
                 from billing_notifications where dedupe_key = 'pajsk_digest:' || :'sm' || ':2027-03'), 'pending row, first payload kept');
select t_assert(not pg_temp.due('mar-day', :'sm'), 'not due again the same month');
select t_assert(pg_temp.due('apr-day', :'sm'), 'due again next month');
select t_assert((pajsk_digest_enqueue(:'sn', '2027-03', '{}', 'Tiada murid') ->> 'recorded')::boolean, 'nothing to report: recorded');
select t_assert((select status = 'skipped' and last_error = 'Tiada murid' from billing_notifications
                 where dedupe_key = 'pajsk_digest:' || :'sn' || ':2027-03'), 'skipped with the reason, so the school is not recomputed');
select t_assert(not pg_temp.due('mar-day', :'sn'), 'skipped month is not due again');
select t_assert((pajsk_digest_enqueue(:'sn', '2027-04', '{"near":1}') ->> 'recorded')::boolean, 'no contact e-mail: still recorded');
select t_assert((select status = 'skipped' and last_error like 'Tiada e-mel%' from billing_notifications
                 where dedupe_key = 'pajsk_digest:' || :'sn' || ':2027-04'), 'no contact e-mail: skipped, visible to the operator');

-- 6. Claim: digests are not caught by the renewal-reminder staleness rule -------------
reset role;   -- rows were created on the real clock; place them on the test clock
update billing_notifications set created_at = (select at from d_now where label = 'mar-day') - interval '1 hour'
 where kind = 'pajsk_digest' and school_id in (:'sm', :'sn');
set role service_role;
select t_assert((select count(*) = 1 from billing_claim_notifications(200, (select at from d_now where label = 'mar-day')) c
                 where c.kind = 'pajsk_digest'), 'the digest is claimed (expires_at null is not "stale")');
reset role;
update billing_notifications set status = 'failed', claimed_at = '2027-03-01 00:00+00'
 where dedupe_key = 'pajsk_digest:' || :'sm' || ':2027-03';
update schools set pajsk_digest = false where id = :'sm';
set role service_role;
select t_assert((select count(*) = 0 from billing_claim_notifications(200, (select at from d_now where label = 'mar-day')) c
                 where c.kind = 'pajsk_digest'), 'switched off before the retry: not claimed');
select t_assert((select status = 'skipped' and last_error like 'Laporan bulanan PAJSK dimatikan%' from billing_notifications
                 where dedupe_key = 'pajsk_digest:' || :'sm' || ':2027-03'), '... and recorded as skipped');
reset role;
update billing_notifications set status = 'failed', last_error = null, claimed_at = '2027-03-01 00:00+00'
 where dedupe_key = 'pajsk_digest:' || :'sm' || ':2027-03';
update schools set pajsk_digest = true where id = :'sm';
set role service_role;
select t_assert((select count(*) = 0 from billing_claim_notifications(200, (select at from d_now where label = 'apr-day')) c
                 where c.kind = 'pajsk_digest'), 'a March digest still failing in April is not sent late');
reset role;
update schools set pajsk_digest = false where id = :'sm';
set role service_role;
select t_assert(pg_temp.due('apr-day', :'sm'), 'switched off: still due, so the month''s snapshot is kept (the PK row is recorded as skipped)');

reset role;
update schools set pajsk_digest = true, plan_expires_at = '2027-03-01 04:00+00' where id = :'sm';
set role service_role;
select t_assert(not pg_temp.due('apr-day', :'sm'), 'locked school (past grace) gets no digest');
reset role;
